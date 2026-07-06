const { app, BrowserWindow, session, ipcMain, shell, Menu } = require("electron");
const path = require("path");
const http = require("http");

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_SCOPE = "openid email profile";

const GITHUB_AUTH_URL = "https://github.com/login/oauth/authorize";
const GITHUB_SCOPE = "read:user user:email";
// GitHub needs one fixed, pre-registered callback URL (no dynamic ports like the
// Google loopback flow) but it doesn't need to actually resolve to anything — we
// intercept the navigation to it from inside the embedded sign-in window before
// Electron ever tries to load it.
const GITHUB_REDIRECT = "https://chronixcore.app/oauth/callback";

const OAUTH_TIMEOUT_MS = 3 * 60 * 1000;

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 720,
        minHeight: 480,
        // Frameless: the OS gives us no titlebar/menu/min-max-close chrome at
        // all, so shell.html draws its own (see #app-titlebar) and drives it
        // through the window-* IPC channels below.
        frame: false,
        backgroundColor: "#121218", // matches theme.css's default (violet) --bg, avoids a white flash before the page paints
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

    // Electron shows no context menu by default. Right-clicking an attachment
    // image (rendered by compose.js as <img src="data:...">) offers a native
    // "Save image as..." — everything else (text, buttons, ...) stays silent.
    win.webContents.on("context-menu", (_event, params) => {
        if (params.mediaType !== "image" || !params.srcURL) return;
        Menu.buildFromTemplate([
            { label: "Save image as…", click: () => win.webContents.downloadURL(params.srcURL) },
        ]).popup({ window: win });
    });

    // Custom titlebar controls (shell.html / preload's chronixWindow bridge).
    // The maximize/unmaximize broadcast covers every way the window state can
    // change — the titlebar button, double-clicking the drag region (native
    // Windows behavior for -webkit-app-region: drag), or dragging to a screen
    // edge to snap — so the titlebar's restore/maximize icon always matches
    // reality regardless of which one triggered it.
    ipcMain.on("window-minimize", () => win.minimize());
    ipcMain.on("window-maximize-toggle", () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
    ipcMain.on("window-close", () => win.close());
    ipcMain.handle("window-is-maximized", () => win.isMaximized());
    win.on("maximize", () => win.webContents.send("window-maximized-changed", true));
    win.on("unmaximize", () => win.webContents.send("window-maximized-changed", false));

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

// GitHub allows sign-in inside an embedded browser window and doesn't support
// PKCE — this opens one directly inside the app and watches its navigation for
// our placeholder redirect URL, which carries the auth code once the user
// approves access.
function runGitHubAuth(clientId, state) {
    return new Promise((resolve, reject) => {
        const authUrl = new URL(GITHUB_AUTH_URL);
        authUrl.searchParams.set("client_id", clientId);
        authUrl.searchParams.set("redirect_uri", GITHUB_REDIRECT);
        authUrl.searchParams.set("scope", GITHUB_SCOPE);
        authUrl.searchParams.set("state", state);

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

        function handleRedirect(navigatedUrl) {
            if (settled || !navigatedUrl || !navigatedUrl.startsWith(GITHUB_REDIRECT)) return;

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
                resolve({ code, redirectUri: GITHUB_REDIRECT });
            }
        }

        authWindow.webContents.on("will-redirect", (_event, navigatedUrl) => handleRedirect(navigatedUrl));
        authWindow.webContents.on("did-navigate", (_event, navigatedUrl) => handleRedirect(navigatedUrl));
        // GITHUB_REDIRECT doesn't resolve to a real page, so the final hop
        // usually shows up as a failed load rather than a successful navigation.
        authWindow.webContents.on("did-fail-load", (_event, _code, _desc, validatedUrl) => handleRedirect(validatedUrl));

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

    // Attachment images are data: URLs, which carry no filename, so Chromium's
    // download manager defaults to something like "download.png" — give it a
    // slightly friendlier name instead.
    session.defaultSession.on("will-download", (_event, item) => {
        if (!/^download(\.\w+)?$/i.test(item.getFilename())) return;
        const ext = (item.getMimeType() || "").split("/").pop() || "png";
        item.setSaveDialogOptions({ defaultPath: `chronix-image-${Date.now()}.${ext}` });
    });

    ipcMain.handle("oauth-authorize", (_event, { provider, clientId, codeChallenge, state }) => {
        if (provider === "google") return runGoogleAuth(clientId, codeChallenge, state);
        if (provider === "github") return runGitHubAuth(clientId, state);
        return Promise.reject(new Error(`Unsupported sign-in provider '${provider}'.`));
    });

    createWindow();
});
