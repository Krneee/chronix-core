// Google/GitHub sign-in. The actual browser/redirect handling happens in
// the main process (see main.js + preload.js) — this just runs the PKCE math
// and the token exchange, then reuses the exact same "we're logged in" path
// as the email/password form in auth.js.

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

async function startOAuthLogin(provider) {
    const status = authStatusEl();
    if (status) status.textContent = "";

    if (!window.chronixOAuth) {
        if (status) status.textContent = "Sign-in isn't available in this window.";
        return;
    }

    try {
        const { clientId } = await api.get(`/auth/oauth/${provider}/config`);
        if (!clientId) throw new Error(`${provider} sign-in hasn't been set up on the server yet.`);

        const codeVerifier = randomToken(32);
        const codeChallenge = await pkceChallengeFor(codeVerifier);
        const state = randomToken(16);

        const { code, redirectUri } = await window.chronixOAuth.authorize(provider, clientId, codeChallenge, state);

        const data = await api.post(`/auth/oauth/${provider}`, { code, codeVerifier, redirectUri });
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

if (typeof module !== "undefined" && module.exports) {
    module.exports = { base64UrlEncode, randomToken, pkceChallengeFor, authStatusEl, startOAuthLogin };
}
