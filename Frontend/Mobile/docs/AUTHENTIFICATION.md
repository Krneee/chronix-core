# Authentication (Mobile)

Documents how the Expo / React Native app signs users in and keeps them signed
in. Files: [api.js](../src/api/api.js), [AuthContext.js](../src/auth/AuthContext.js),
[RootNavigator.js](../src/navigation/RootNavigator.js),
[LoginScreen.js](../src/screens/LoginScreen.js),
[RegisterScreen.js](../src/screens/RegisterScreen.js),
[SettingsScreen.js](../src/screens/SettingsScreen.js),
[PresenceContext.js](../src/realtime/PresenceContext.js).

## Overview

There is exactly one way in: email/password. Unlike the Electron app there is
**no OAuth on mobile** — Google/GitHub sign-in was Electron-only (it needs a
loopback HTTP server / embedded browser window that a React Native runtime
can't provide), so it was intentionally left out here.

Both login and register end the same way — a JWT and a user object are written
to `AsyncStorage`, and `AuthContext` flips `user` from `null` to the signed-in
user, which makes [RootNavigator](../src/navigation/RootNavigator.js) swap the
login stack for the app. There is no refresh token or silent renewal: the JWT
is long-lived and the user simply logs in again once it expires — except here a
401 auto-logs-them-out (see [Session persistence](#session-persistence--route-guards)).

The equivalent of the Electron app's `localStorage` is `AsyncStorage`, wrapped
behind a tiny session API in [api.js](../src/api/api.js):

```js
const TOKEN_KEY = "chronix_token";
const USER_KEY  = "chronix_user";

setSession(token, user)  // AsyncStorage.setItem both keys
getToken()               // read chronix_token
getStoredUser()          // read + JSON.parse chronix_user
clearSession()           // AsyncStorage.multiRemove both keys
```

## Email / password login & register

State lives in `AuthContext` (a React context), not in the screens. The
screens only collect input and call `login(...)` / `register(...)`; the context
does the request, persists the session, and updates `user`.

```mermaid
sequenceDiagram
    participant User
    participant Screen as LoginScreen / RegisterScreen
    participant Auth as AuthContext
    participant API as api.js
    participant Backend as AuthController

    User->>Screen: Submit form
    Screen->>Auth: login(email, password)<br/>or register(username, displayName, email, password)
    Auth->>API: POST /auth/login { email, password }<br/>or POST /auth/register { username, displayName, email, password }
    API->>Backend: fetch(apiBaseUrl + path)
    alt Success
        Backend-->>API: 200 { token, user }
        API-->>Auth: { token, user }
        Auth->>Auth: await setSession(token, user)  // AsyncStorage
        Auth->>Auth: setUser(user)
        Note over Auth,Screen: RootNavigator sees user !== null<br/>and renders the app stack
    else Failure
        Backend-->>API: 401 / 409 / 400 + text body
        API-->>Auth: throw Error(message)
        Auth-->>Screen: rejected promise
        Screen->>Screen: setError(err.message) → inline red text
    end
```

The backend (`AuthController.Register`/`Login`) hashes passwords with BCrypt,
returns a generic "Invalid email or password" for both an unknown email *and* a
wrong password (so the response never leaks which one it was), and transparently
re-enables a previously disabled account on a successful login.

## The request layer (`api.js`)

Every call goes through `apiRequest`, which centralises three things the screens
never have to think about: the base URL, the Bearer token, and a 401 handler.

```mermaid
flowchart TD
    A["api.get/post/put/patch/delete(path, body)"] --> B["apiRequest(path, options)"]
    B --> C["token = await getToken()"]
    C --> D["fetch(apiBaseUrl + path,<br/>headers: Authorization: Bearer token,<br/>10s AbortController timeout)"]
    D --> E{"res.status?"}
    E -- "401" --> F["clearSession()<br/>_unauthorizedCallback()<br/>throw 'Session expired'"]
    E -- "!ok" --> G["throw Error(res.text())"]
    E -- "204" --> H["return null"]
    E -- "ok" --> I["return res.json()"]
```

- **Base URL** — `DEFAULT_API_BASE_URL` points at the deployed backend so the
  app works out of the box. `setApiBaseUrl(url)` overrides it for local dev
  (Android emulators can't reach `localhost`, so a LAN IP is used).
- **Timeout** — `fetch` has no default timeout; an `AbortController` aborts
  after 10s so a stuck server surfaces as an error instead of an infinite spinner.
- **401 handling** — on any 401 the session is cleared and a registered
  `_unauthorizedCallback` fires. This is the mobile app's global auto-logout,
  which the Electron app does *not* have.

## Session persistence & route guards

There is no per-screen guard like the Electron app's inline
`if (!localStorage.getItem(...))` checks. Instead a single source of truth —
`AuthContext.user` — decides the whole navigation tree.

On startup `AuthProvider` restores the session from `AsyncStorage`, then
refreshes the user from the backend in the background so changes made elsewhere
(e.g. a new avatar set in the Windows app) show up without a re-login:

```mermaid
flowchart TD
    A["AuthProvider mounts"] --> B["setUnauthorizedCallback(() => setUser(null))"]
    B --> C["token = await getToken()<br/>storedUser = await getStoredUser()"]
    C --> D{"token && storedUser?"}
    D -- "no" --> E["setIsLoading(false)<br/>→ RootNavigator shows Login"]
    D -- "yes" --> F["setUser(storedUser)  // render immediately"]
    F --> G["GET /users/{id} in background (not awaited)"]
    G -- "fresh user" --> H["setUser(fresh)<br/>setSession(token, fresh)"]
    G -- "offline / stale token" --> I["keep stored user"]
    F --> J["setIsLoading(false)"]
```

`RootNavigator` then renders one of three things:

```jsx
if (isLoading) return <Spinner />;          // still restoring the session
return user
    ? <AppStack />                          // App tabs + Call modal
    : <AuthStack />;                         // Login + Register
```

Because the whole tree keys off `user`, calling `setUser(null)` — from logout
*or* from the 401 callback — instantly returns the user to the login screen; no
screen has to guard itself.

Identity for realtime is read from the stored user, not decoded from the JWT.
`PresenceContext` opens the SignalR hub with an
`accessTokenFactory: () => getToken()` (the token can't be sent as a header on a
WebSocket, so SignalR appends it as an `access_token` query param) and keys all
of its per-account storage off `user.id`.

## Logout

```mermaid
flowchart LR
    A["Tap Log Out (SettingsScreen)"] --> B["logout() in AuthContext"]
    B --> C["await clearSession()  // multiRemove both keys"]
    C --> D["setUser(null)"]
    D --> E["RootNavigator renders AuthStack"]
    E --> F["PresenceContext effect cleanup:<br/>UpdatePresence(0) → hub.stop()"]
```

Logout never calls a backend endpoint — the JWT isn't revoked server-side, the
session is just erased from `AsyncStorage` and `user` is set to `null`. Unlike
the Electron app (which leaves the token in `localStorage` until overwritten),
here `clearSession()` removes both keys outright. Because `user` is now `null`,
`PresenceContext`'s effect tears down: it sends `UpdatePresence(0)` (offline)
over SignalR before stopping the connection, so other users see the account go
offline immediately.

## Account changes (email / password / delete)

These live in [SettingsScreen.js](../src/screens/SettingsScreen.js) and go
through [users.js](../src/api/users.js), reusing the same authenticated request
layer:

- **Change email** — `PATCH /users/{id}/email { email }`, then a no-op
  `updateUser({})` to pull the refreshed `UserDto` (now including the new email)
  back into local state and `AsyncStorage`.
- **Change password** — `POST /users/{id}/change-password { currentPassword,
  newPassword }`. The current password must be confirmed server-side; it lives
  on the *users* controller (not auth) so it stays behind the `[Authorize]` gate.
- **Delete account** — the user must type the literal word `DELETE` into the
  modal as confirmation (the backend has no separate confirm step — it just
  deletes on `DELETE /users/{id}`). On success the local session is cleared via
  the same `logout()` path, since the account and its token no longer exist.

## Known gaps

- No token refresh/expiry handling — an expired JWT surfaces as a 401, which
  now force-logs-out the user via the global `_unauthorizedCallback` (an
  improvement over the Electron app, which just shows inline errors).
- No OAuth (Google/GitHub) — email/password only, by design.
- No "remember me" distinction — `AsyncStorage` is always persistent, so every
  login is effectively remembered until logout or a 401 clears it.
- 2FA, password reset, and email verification exist as backend concepts
  (`IsVerified` on the user model) but have no mobile flow.
