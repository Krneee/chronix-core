# Authentication (Frontend)

Documents how the Web app signs users in and keeps them signed in. Files:
[auth.js](../app/js/auth.js), [oauth.js](../app/js/oauth.js),
[shell.js](../app/js/shell.js).

## Overview

There are two ways in: email/password (`auth.js`) and OAuth via Google
(`oauth.js`). Both end the same way: a JWT and a user object land in
`localStorage`, and the app navigates to `index.html`. There is no refresh
token or silent renewal: the JWT is long-lived and the user simply logs in
again once it expires (see [Session persistence](#session-persistence--route-guards)).

`auth.js` itself is byte-identical to the Windows app's, see
[Windows' AUTHENTICATION.md](../../Windows/docs/AUTHENTICATION.md#email--password-login--register)
for the email/password sequence diagram, which applies unchanged here.
`oauth.js` is where Web and Windows genuinely diverge.

## OAuth (Google only, no GitHub, and why)

Electron can open the OS's real browser or spawn its own embedded
`BrowserWindow` from the **main process**, and intercept a navigation before
it resolves; neither is possible from a plain browser tab. So instead of
the main-process loopback/embedded-window dance Windows uses, the Web app
does a textbook **Authorization Code + PKCE** flow entirely in the browser:
redirect the whole page to Google, let Google redirect back to this same
page with `?code=&state=`, and pick the flow back up on load.

```mermaid
sequenceDiagram
    participant User
    participant UI as oauth.js
    participant Google
    participant Backend as AuthController

    User->>UI: Click "Continue with Google" (on login.html or register.html)
    UI->>Backend: GET /auth/oauth/google/config?platform=web
    Backend-->>UI: { clientId }
    UI->>UI: generate PKCE code_verifier + code_challenge + state
    UI->>UI: sessionStorage.setItem("chronix_oauth_pending",<br/>{ provider, state, redirectUri, codeVerifier })
    UI->>Google: window.location.href = authorize URL<br/>(client_id, redirect_uri=location.origin+pathname, code_challenge, state)
    Note over User,Google: Full page navigation away, the JS heap is gone.<br/>sessionStorage is what survives the round trip.
    Google-->>UI: redirects back to the same URL with ?code=...&state=...
    UI->>UI: consumeOAuthRedirect() runs on every load of login.html/register.html,<br/>strips ?code/state from the URL either way (history.replaceState)
    UI->>UI: read sessionStorage, verify state matches, remove it
    UI->>Backend: POST /auth/oauth/google?platform=web<br/>{ code, codeVerifier, redirectUri }
    Backend->>Google: exchange code for tokens + verify identity (server-side)
    Backend-->>UI: 200 { token, user }
    UI->>UI: same localStorage + navigate steps as password login
```

`consumeOAuthRedirect()` is a no-op on a completely normal page load (no
`code`/`error` query param); it only does anything on the one load where the
provider is redirecting back.

### Why GitHub isn't offered here (unlike Windows)

GitHub OAuth Apps require one **fixed, real, pre-registered** callback URL
that the browser actually navigates to. Electron can get away with a
placeholder URL (`https://chronixcore.app/oauth/callback`) because it
intercepts the navigation before the request ever completes, but a browser
tab has no such trick: the callback has to be this app's own real production
page. Since the Web app's production domain isn't finalized yet, GitHub
sign-in is deferred until either that's decided or a domain-independent flow
(a backend-mediated callback on the already-stable API domain, or GitHub's
device-code flow) is chosen. Google works today because its **Desktop**
client type (used here) doesn't require a fixed redirect URI at all, see the
comment at the top of [oauth.js](../app/js/oauth.js) for the follow-up needed
once the Web app's domain is set (re-verify the Google client is registered
for the actual origin; `OAuth:google:Web` in
`Backend/ChronixCore/ChronixCore/appsettings.json`).

### Why `sessionStorage`, not a JS variable

A normal OAuth popup/loopback flow can keep state in memory because the
window/process never goes away. A full-page redirect **does**: navigating to
Google and back is a completely fresh page load, so `codeVerifier`/`state`
have to survive in something that outlives the JS heap. `sessionStorage`
(cleared once read, and scoped to the tab) is that mechanism; a `state`
mismatch or missing session on the way back is treated as "the request
could not be verified" rather than silently trusting the redirect.

## Session persistence & route guards

Identical to Windows, see
[Windows' AUTHENTICATION.md](../../Windows/docs/AUTHENTICATION.md#session-persistence--route-guards).
Every top-level page checks `localStorage.getItem("chronix_token")` for
itself before anything else runs, and `api.js` attaches the same token as a
Bearer header on every request.

## Logout

Identical to Windows, see
[Windows' AUTHENTICATION.md](../../Windows/docs/AUTHENTICATION.md#logout).
`settings.js` is the same file; the shell-vs-standalone `postMessage` branch
behaves the same way since the Web app uses the same `shell.html` iframe
structure.

## The shell (why `postMessage` shows up everywhere)

Same architecture as Windows, see
[OVERVIEW.md](OVERVIEW.md#shell-architecture) for the one difference
(no custom titlebar).

## Known gaps

- No token refresh/expiry handling, same as Windows.
- No "remember me" distinction: `localStorage` is always persistent.
- GitHub sign-in is Windows-only for now (see above).
- No automated test covers `oauth.js`'s browser-redirect branch. Windows'
  `tests/oauth.test.js` only exercises the Electron-loopback code path,
  since that's the file that exists over there. See
  [TESTING.md](TESTING.md).
