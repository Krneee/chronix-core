# Authentication (Frontend)

Documents how the Electron app signs users in and keeps them signed in.
Files: [auth.js](../app/js/auth.js), [oauth.js](../app/js/oauth.js),
[preload.js](../app/preload.js), [main.js](../app/main.js),
[shell.js](../app/js/shell.js).

## Overview

There are two ways in: email/password (`auth.js`) and OAuth via Google or
GitHub (`oauth.js`). Both end the same way — a JWT and a user object land in
`localStorage`, and the app navigates to `index.html`. There is no refresh
token or silent renewal: the JWT is long-lived and the user simply logs in
again once it expires (see [Session persistence](#session-persistence--route-guards)).

## Email / password login & register

```mermaid
sequenceDiagram
    participant User
    participant UI as auth.js
    participant API as api.js
    participant Backend as AuthController

    User->>UI: Submit #login-form / #register-form
    UI->>API: POST /auth/login {email, password}<br/>or POST /auth/register {username, displayName, email, password}
    API->>Backend: fetch(...)
    alt Success
        Backend-->>API: 200 { token, user }
        API-->>UI: { token, user }
        UI->>UI: localStorage.setItem("chronix_token", token)
        UI->>UI: localStorage.setItem("chronix_user", JSON.stringify(user))
        alt Running inside shell.html (window.parent !== window)
            UI->>Shell: postMessage({ type: "login-success" })
        else Standalone window
            UI->>UI: window.location.href = "../../index.html"
        end
    else Failure
        Backend-->>API: 401 / 409 / 400
        API-->>UI: throw Error(message)
        UI->>UI: show error in #login-status / #register-status
    end
```

The backend (`AuthController.Register`/`Login`) hashes passwords with BCrypt,
returns a generic "Invalid email or password" for both an unknown email *and*
a wrong password (so the response never leaks which one it was), and
transparently re-enables a previously disabled account on a successful login.

## OAuth (Google / GitHub)

Google and GitHub need very different flows — Google refuses to complete
sign-in inside any embedded/automated browser surface, GitHub doesn't. Both
end up producing the same `{ code, redirectUri }` pair that `oauth.js` then
exchanges for a token exactly like the password form does.

```mermaid
sequenceDiagram
    participant User
    participant UI as oauth.js (renderer)
    participant Preload as preload.js
    participant Main as main.js (Electron main process)
    participant Provider as Google / GitHub
    participant Backend as AuthController

    User->>UI: Click "Continue with Google/GitHub"
    UI->>Backend: GET /auth/oauth/{provider}/config
    Backend-->>UI: { clientId }
    UI->>UI: generate PKCE code_verifier + code_challenge (Google only) + state
    UI->>Preload: window.chronixOAuth.authorize(provider, clientId, codeChallenge, state)
    Preload->>Main: ipcRenderer.invoke("oauth-authorize", {...})

    alt provider === "google"
        Main->>Main: start a temporary http://127.0.0.1:{port}/callback server
        Main->>Provider: shell.openExternal(authUrl) — opens the OS default browser
        Provider-->>Main: GET /callback?code=...&state=... (loopback redirect)
        Main->>Main: verify state, stop the temp server
    else provider === "github"
        Main->>Main: open a small embedded BrowserWindow at the GitHub authorize URL
        Provider-->>Main: redirect to the fixed https://chronixcore.app/oauth/callback?code=...
        Main->>Main: intercept the navigation before it actually loads, extract code
    end

    Main-->>Preload: { code, redirectUri }
    Preload-->>UI: { code, redirectUri }
    UI->>Backend: POST /auth/oauth/{provider} { code, codeVerifier, redirectUri }
    Backend->>Provider: exchange code for tokens + verify identity (server-side, has the client secret)
    Backend-->>UI: 200 { token, user }
    UI->>UI: same localStorage + navigate steps as password login
```

Why the split main-process approach: only the Electron **main** process can
open a loopback HTTP server or a separate `BrowserWindow` — a renderer can't,
and `preload.js` is the only bridge between the two (via
`contextBridge.exposeInMainWorld("chronixOAuth", ...)`, since the app runs
with `contextIsolation: true`). The renderer never sees a client secret; it
only ever handles an authorization *code*, which the backend exchanges
server-side (`IExternalAuthService.ExchangeCodeAsync`).

GitHub's `GITHUB_REDIRECT` (`https://chronixcore.app/oauth/callback`) doesn't
have to resolve to a real page — `main.js` watches the embedded window's
navigation events (`will-redirect`, `did-navigate`, `did-fail-load`) and
intercepts the code before the request actually completes.

## Session persistence & route guards

There's no central "auth state" module — every top-level page checks
`localStorage` for itself, inline, before anything else runs:

```js
// index.html, directmessages.html
if (!localStorage.getItem("chronix_token")) {
    window.location.href = "html/login/login.html"; // or "../login/login.html"
}
```

`api.js` reads the same key on every request and attaches it as a Bearer
token:

```js
Authorization: `Bearer ${localStorage.getItem("chronix_token")}`
```

If the token is missing/expired, requests fail with 401 and each page
generally just shows an inline error — there's no global 401 interceptor that
force-logs-out the user. Presence (`UpdatePresence` over SignalR) and
everything else that needs identity reads `localStorage.getItem("chronix_user")`
directly rather than decoding the JWT client-side.

## Logout

```mermaid
flowchart LR
    A["Click Log Out\n(settings.js goToLogin)"] --> B{"window.parent !== window?"}
    B -- "yes (inside shell.html)" --> C["postMessage({type: 'logout'})"]
    C --> D["shell.js: clear voice/call state,\nmainFrame.src = 'html/login/login.html'"]
    B -- "no (standalone)" --> E["window.location.href = '../login/login.html'"]
```

Logout never calls a backend endpoint — the JWT isn't revoked server-side,
`localStorage` just stops being read as "logged in" once the user is back on
`login.html` (the token itself is left in `localStorage` until the next
successful login overwrites it). Logging back in — including via a linked
OAuth provider — also clears `IsDisabled` on the account if it had been
deactivated from Settings.

## The shell (why `postMessage` shows up everywhere)

The app's real entry point is `shell.html`, not `index.html` — see
[main.js](../app/main.js) (`win.loadFile("shell.html")`). It hosts two
stacked `<iframe>`s: `#main-frame` (starts at `login.html`, then `index.html`
after login) and `#overlay-frame` (DMs, settings — anything opened "on top").
Voice/call state lives in `shell.js` itself so a call keeps running while the
overlay changes underneath it. Every page navigation and cross-cutting event
(`login-success`, `logout`, `navigate`, `voice-joined`, `dm-call-active`, ...)
goes through `window.postMessage` for this reason — the pages are separate
iframe documents, not client-side routes in one SPA.

## Known gaps

- No token refresh/expiry handling — a session just stops working once the
  JWT expires, surfacing as 401s on whatever the user does next.
- No "remember me" / persistent-vs-session distinction — `localStorage` is
  always persistent, so every login is effectively "remembered" until
  overwritten.
- Disabling 2FA, password reset, and email verification exist as fields on
  the backend user model (`IsVerified`) but have no frontend flow.
