const { app, BrowserWindow, session, ipcMain, shell } = require("electron");
const path = require("path");
const http = require("http");

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_SCOPE = "openid email profile";

const MICROSOFT_AUTH_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MICROSOFT_SCOPE = "openid email profile offline_access";
// Microsoft's own placeholder redirect URI for native/desktop apps — the sign-in
// page finishes by navigating here with the auth code in the query string, which
// we watch for from inside the embedded window instead of needing a listener.
const MICROSOFT_NATIVE_REDIRECT = "https://login.microsoftonline.com/common/oauth2/nativeclient";

const OAUTH_TIMEOUT_MS = 3 * 60 * 1000;

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, "preload.js"),
            // login.html/register.html run inside shell.html's <iframe>, not as the
            // top-level document — this makes the preload (and its chronixOAuth
            // bridge) load in that subframe too, not just the outer shell window.
            nodeIntegrationInSubFrames: true,
        },
    });

    win.loadFile("shell.html");
}

// Google refuses to complete sign-in inside any embedded/automated browser
// surface, so this opens the user's real system browser and captures the
// redirect on a temporary local server instead — the "loopback" flow Google's
// own guidance recommends for installed/desktop apps.
function runGoogleAuth(clientId, codeChallenge, state) {
    return new Promise((resolve, reject) => {
        let redirectUri;
        let timeout;

        const server = http.createServer((req, res) => {
            const url = new URL(req.url, "http://127.0.0.1");
            if (url.pathname !== "/callback") {
                res.writeHead(404).end();
                return;
            }

            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end("<html><body>Signed in — you can close this tab and return to Chronix Core.</body></html>");

            clearTimeout(timeout);
            server.close();

            const code = url.searchParams.get("code");
            const returnedState = url.searchParams.get("state");
            if (!code || returnedState !== state) {
                reject(new Error("Sign-in was cancelled or invalid."));
                return;
            }
            resolve({ code, redirectUri });
        });

        server.on("error", reject);

        server.listen(0, "127.0.0.1", () => {
            const port = server.address().port;
            redirectUri = `http://127.0.0.1:${port}/callback`;

            const authUrl = new URL(GOOGLE_AUTH_URL);
            authUrl.searchParams.set("client_id", clientId);
            authUrl.searchParams.set("redirect_uri", redirectUri);
            authUrl.searchParams.set("response_type", "code");
            authUrl.searchParams.set("scope", GOOGLE_SCOPE);
            authUrl.searchParams.set("code_challenge", codeChallenge);
            authUrl.searchParams.set("code_challenge_method", "S256");
            authUrl.searchParams.set("state", state);

            shell.openExternal(authUrl.toString());

            timeout = setTimeout(() => {
                server.close();
                reject(new Error("Sign-in timed out."));
            }, OAUTH_TIMEOUT_MS);
        });
    });
}

// Microsoft (unlike Google) allows sign-in inside an embedded browser window,
// so this opens one directly inside the app and watches its navigation for
// the native-client redirect that carries the auth code.
function runMicrosoftAuth(clientId, codeChallenge, state) {
    return new Promise((resolve, reject) => {
        const authUrl = new URL(MICROSOFT_AUTH_URL);
        authUrl.searchParams.set("client_id", clientId);
        authUrl.searchParams.set("redirect_uri", MICROSOFT_NATIVE_REDIRECT);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("scope", MICROSOFT_SCOPE);
        authUrl.searchParams.set("code_challenge", codeChallenge);
        authUrl.searchParams.set("code_challenge_method", "S256");
        authUrl.searchParams.set("state", state);
        authUrl.searchParams.set("response_mode", "query");

        const authWindow = new BrowserWindow({
            width: 500,
            height: 650,
            autoHideMenuBar: true,
            webPreferences: { nodeIntegration: false, contextIsolation: true },
        });

        let settled = false;
        const timeout = setTimeout(() => {
            if (settled) return;
            settled = true;
            authWindow.close();
            reject(new Error("Sign-in timed out."));
        }, OAUTH_TIMEOUT_MS);

        function handleNavigation(navigatedUrl) {
            if (settled || !navigatedUrl.startsWith(MICROSOFT_NATIVE_REDIRECT)) return;

            const parsed = new URL(navigatedUrl);
            const code = parsed.searchParams.get("code");
            const returnedState = parsed.searchParams.get("state");
            const error = parsed.searchParams.get("error_description") || parsed.searchParams.get("error");

            settled = true;
            clearTimeout(timeout);
            authWindow.close();

            if (error) {
                reject(new Error(error));
            } else if (!code || returnedState !== state) {
                reject(new Error("Sign-in was cancelled or invalid."));
            } else {
                resolve({ code, redirectUri: MICROSOFT_NATIVE_REDIRECT });
            }
        }

        authWindow.webContents.on("will-redirect", (_event, navigatedUrl) => handleNavigation(navigatedUrl));
        authWindow.webContents.on("did-navigate", (_event, navigatedUrl) => handleNavigation(navigatedUrl));

        authWindow.on("closed", () => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            reject(new Error("Sign-in window was closed."));
        });

        authWindow.loadURL(authUrl.toString());
    });
}

app.whenReady().then(() => {
    // Chromium checks multiple internal permission names (media, microphone, audioCapture, …)
    // when resolving getUserMedia in subframes. Returning false for any unknown name aborts
    // the whole check, so we grant all permissions for this local desktop app.
    session.defaultSession.setPermissionCheckHandler(() => true);
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));

    ipcMain.handle("oauth-authorize", (_event, { provider, clientId, codeChallenge, state }) => {
        if (provider === "google") return runGoogleAuth(clientId, codeChallenge, state);
        if (provider === "microsoft") return runMicrosoftAuth(clientId, codeChallenge, state);
        return Promise.reject(new Error(`Unsupported sign-in provider '${provider}'.`));
    });

    createWindow();
});
