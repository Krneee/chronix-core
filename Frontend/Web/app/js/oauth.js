// Browser-native Google sign-in for the Web app. Windows' js/oauth.js does
// the same PKCE math and backend exchange, but gets the authorization code
// via an Electron-only loopback HTTP server that doesn't exist in a plain
// browser tab. Here the whole page just redirects to the provider and back
// instead — a standard Authorization Code + PKCE flow. The backend
// endpoints/contract are unchanged; only how the browser obtains the "code"
// differs.
//
// GitHub is intentionally NOT offered here (unlike desktop): GitHub OAuth
// Apps need one fixed, real callback URL that the browser actually loads —
// unlike Electron, there's no way to intercept the redirect before it
// resolves, so the callback has to be the Web app's own real production
// page. Since that domain isn't decided yet, GitHub sign-in is deferred
// until either the domain is final or a domain-independent flow (e.g. a
// backend-mediated callback on the already-stable API domain, or GitHub's
// device-code flow) is chosen. Google works today because its Desktop client
// type doesn't need a fixed redirect at all — the Web client type has the
// same "needs a real registered origin" requirement as GitHub for the actual
// production rollout, so re-verify the app.json/console registration once
// the domain is set.
//
// This needs its own registered OAuth client, separate from desktop's — see
// OAuth:google:Web in Backend/ChronixCore/ChronixCore/appsettings.json.
// redirectUri below is computed from location.origin/pathname at runtime
// (no hardcoded domain) — whatever domain this ends up deployed to must be
// registered with Google as an allowed redirect URI for sign-in to actually
// work; until then this fails gracefully with a clear error.

const OAUTH_SESSION_KEY = "chronix_oauth_pending";

const PROVIDER_AUTHORIZE_URLS = {
    google: "https://accounts.google.com/o/oauth2/v2/auth",
};
const PROVIDER_SCOPES = {
    google: "openid email profile",
};

function base64UrlEncode(bytes) {
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(byteLength) {
    return base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function pkceChallengeFor(codeVerifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
    return base64UrlEncode(new Uint8Array(digest));
}

function authStatusEl() {
    return document.getElementById("login-status") || document.getElementById("register-status");
}

// The exact URL of whichever page (login.html or register.html) the sign-in
// button was clicked from — this is what gets registered with the provider
// as the redirect URI, and must be recomputed identically on the way back.
function currentRedirectUri() {
    return location.origin + location.pathname;
}

async function startOAuthLogin(provider) {
    const status = authStatusEl();
    if (status) status.textContent = "";

    try {
        const { clientId } = await api.get(`/auth/oauth/${provider}/config?platform=web`);
        if (!clientId) throw new Error(`${provider} sign-in hasn't been set up on the server yet.`);

        const state = randomToken(16);
        const redirectUri = currentRedirectUri();
        const session = { provider, state, redirectUri };

        const authUrl = new URL(PROVIDER_AUTHORIZE_URLS[provider]);
        authUrl.searchParams.set("client_id", clientId);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("scope", PROVIDER_SCOPES[provider]);
        authUrl.searchParams.set("state", state);

        // Only Google uses PKCE; GitHub's plain OAuth2 flow doesn't need it.
        if (provider === "google") {
            const codeVerifier = randomToken(32);
            session.codeVerifier = codeVerifier;
            authUrl.searchParams.set("code_challenge", await pkceChallengeFor(codeVerifier));
            authUrl.searchParams.set("code_challenge_method", "S256");
        }

        // sessionStorage (not a JS variable) survives the full-page navigation
        // away and back.
        sessionStorage.setItem(OAUTH_SESSION_KEY, JSON.stringify(session));
        window.location.href = authUrl.toString();
    } catch (err) {
        if (status) status.textContent = `Sign-in failed: ${err.message}`;
    }
}

// Runs on every load of login.html/register.html. If this load is the
// provider redirecting back with ?code=&state=(or ?error=...), completes the
// sign-in; otherwise it's a no-op on a normal page load.
async function consumeOAuthRedirect() {
    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    const returnedState = params.get("state");
    const error = params.get("error_description") || params.get("error");
    if (!code && !error) return;

    // Strip code/state/error from the URL either way, so refreshing the page
    // afterward can't replay the exchange.
    history.replaceState(null, "", location.pathname);

    const status = authStatusEl();
    const raw = sessionStorage.getItem(OAUTH_SESSION_KEY);
    sessionStorage.removeItem(OAUTH_SESSION_KEY);

    if (error) {
        if (status) status.textContent = `Sign-in failed: ${error}`;
        return;
    }

    let session = null;
    try {
        session = raw ? JSON.parse(raw) : null;
    } catch {
        // Malformed/missing session — handled by the null check below.
    }
    if (!session || session.state !== returnedState) {
        if (status) status.textContent = "Sign-in failed: the request could not be verified.";
        return;
    }

    try {
        const data = await api.post(`/auth/oauth/${session.provider}?platform=web`, {
            code,
            codeVerifier: session.codeVerifier,
            redirectUri: session.redirectUri,
        });
        localStorage.setItem("chronix_token", data.token);
        localStorage.setItem("chronix_user", JSON.stringify(data.user));
        if (window.parent !== window) {
            window.parent.postMessage({ type: "login-success" }, "*");
        } else {
            window.location.href = "../../index.html";
        }
    } catch (err) {
        if (status) status.textContent = `Sign-in failed: ${err.message}`;
    }
}

document.querySelectorAll("[data-oauth-provider]").forEach((btn) => {
    btn.addEventListener("click", () => startOAuthLogin(btn.dataset.oauthProvider));
});

consumeOAuthRedirect();

if (typeof module !== "undefined" && module.exports) {
    module.exports = { base64UrlEncode, randomToken, pkceChallengeFor, authStatusEl, startOAuthLogin, consumeOAuthRedirect };
}
