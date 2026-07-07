# Authentication (Backend)

How the API authenticates users: JWT bearer tokens for every request, issued
either by email/password or by verifying a Google/GitHub OAuth sign-in
server-side. Files: [AuthController.cs](../Controllers/AuthController.cs),
[OAuthController.cs](../Controllers/OAuthController.cs),
[TokenService.cs](../Services/TokenService.cs),
[ExternalAuthService.cs](../Services/ExternalAuthService.cs),
[ClaimsPrincipalExtensions.cs](../Services/ClaimsPrincipalExtensions.cs),
[SubUserIdProvider.cs](../Services/SubUserIdProvider.cs), wired up in
[Program.cs](../Program.cs).

## Everything requires a token by default

`Program.cs` installs a **fallback authorization policy** that requires an
authenticated user on every endpoint. So a controller is protected even without
an `[Authorize]` attribute — the only public surface is what explicitly opts out
with `[AllowAnonymous]`: the whole [AuthController](../Controllers/AuthController.cs)
(login/register/oauth) and the invite **preview** (`GET /api/invites/{code}`).

## The JWT

[TokenService](../Services/TokenService.cs) issues an HS256 token carrying three
claims — `sub` (the user id), `unique_name` (username), `email` — valid for
**7 days**. There is no refresh token: when it expires the client just logs in
again.

```mermaid
flowchart LR
    A[login / register / oauth success] --> B["TokenService.CreateToken(user)"]
    B --> C["JWT { sub, unique_name, email }, exp +7d, HS256(Jwt:Key)"]
    C --> D[client stores it]
    D --> E["every request: Authorization: Bearer <jwt>"]
    E --> F["JwtBearer validates issuer/audience/lifetime/signature"]
    F --> G["User.GetUserId() reads the 'sub' claim"]
```

### The `sub`-claim gotcha (`MapInboundClaims = false`)

By default the JWT handler **remaps** short claim names to long .NET URIs
(`sub` → `ClaimTypes.NameIdentifier`). The whole app is built to read `sub`
directly ([ClaimsPrincipalExtensions.GetUserId](../Services/ClaimsPrincipalExtensions.cs)),
so `Program.cs` sets `options.MapInboundClaims = false` to keep the original
names. Without it, `GetUserId()` reads `null` and every authenticated call 500s.
The same fix is applied when validating Google's ID token in
[ExternalAuthService](../Services/ExternalAuthService.cs).

### Tokens over SignalR

WebSocket/SSE transports can't send an `Authorization` header, so the JS client
appends the token as an `access_token` query string. `Program.cs`'s
`OnMessageReceived` event copies that into `context.Token` for requests under
`/hubs`. And because `sub` isn't `NameIdentifier`, SignalR's default user-id
resolution would return null — [SubUserIdProvider](../Services/SubUserIdProvider.cs)
reads `sub` so `Clients.User(id)` (used for all the WebRTC signaling in
[ChatHub](../Hubs/ChatHub.cs)) reaches the right connection. See
[VOICE_AND_CALLS.md](VOICE_AND_CALLS.md).

## Email / password

```mermaid
sequenceDiagram
    participant Client
    participant Auth as AuthController
    participant DB as MyDbContext

    rect rgb(240,240,240)
    note over Client,DB: Register — POST /api/auth/register
    Client->>Auth: { username, displayName, email, password }
    Auth->>DB: any user with same username OR email?
    alt taken
        DB-->>Auth: yes
        Auth-->>Client: 409 Conflict
    else free
        Auth->>Auth: PasswordHash = BCrypt.HashPassword(password)
        Auth->>DB: insert User
        Auth-->>Client: 200 { token, user }
    end
    end

    rect rgb(240,240,240)
    note over Client,DB: Login — POST /api/auth/login
    Client->>Auth: { email, password }
    Auth->>DB: FindUserByEmailAsync(email)
    Auth->>Auth: user == null OR PasswordHash == null OR !BCrypt.Verify → 401
    note right of Auth: one generic "Invalid email or password"<br/>for all three cases — never leaks which
    Auth->>Auth: if IsDisabled → re-enable the account
    Auth-->>Client: 200 { token, user }
    end
```

Passwords are hashed with BCrypt and never stored or returned in plaintext (the
`UserDto` has no password field at all). A previously **disabled** account is
transparently re-enabled on a successful login (same for OAuth login).

## OAuth (Google / GitHub) — verified server-side

The client runs the provider's authorization-code dance (Google adds PKCE) and
hands the API only the resulting `code`. The **server** exchanges it and proves
identity itself, so the client can never just assert "I am user X".

```mermaid
sequenceDiagram
    participant Client
    participant Auth as AuthController
    participant Ext as ExternalAuthService
    participant Provider as Google / GitHub
    participant DB as MyDbContext

    Client->>Auth: GET /api/auth/oauth/{provider}/config?platform=
    Auth-->>Client: { clientId }  (client id isn't secret)
    note over Client,Provider: client obtains an authorization code from the provider
    Client->>Auth: POST /api/auth/oauth/{provider} { code, codeVerifier?, redirectUri }
    Auth->>Ext: ExchangeCodeAsync(provider, code, ...)
    alt Google (OpenID Connect)
        Ext->>Provider: POST token endpoint (code + PKCE verifier + client secret)
        Provider-->>Ext: id_token + access_token
        Ext->>Ext: validate id_token signature via Google's JWKS
    else GitHub (plain OAuth2, no ID token)
        Ext->>Provider: POST token endpoint → access_token
        Ext->>Provider: GET /user (+ /user/emails) with that token
        Provider-->>Ext: profile + verified primary email
    end
    Ext-->>Auth: { providerUserId, email, name, tokens }
    Auth->>DB: FindOAuthProviderAsync → else FindUserByEmailAsync → else create user
    Auth->>DB: HandleOAuthCallbackAsync (link provider / refresh tokens)
    Auth-->>Client: 200 { token, user }   (a normal ChronixCore JWT)
```

Account resolution order on OAuth login: an existing **provider link** →
otherwise **match by verified email** (so a password user can add Google sign-in
without a duplicate account) → otherwise **create** a new user with a unique
username derived from the email and `IsVerified = true` (the provider already
verified it, and `PasswordHash = null` so email/password login stays disabled
until they set one).

**Desktop vs. Web clients** need separate OAuth registrations (Google's Desktop
client type only accepts loopback redirects; a GitHub OAuth App has one fixed
callback) — the `platform` query param picks `OAuth:{provider}` vs.
`OAuth:{provider}:Web` from config. The client secret never leaves the server.

### Managing links

[OAuthController](../Controllers/OAuthController.cs) (`/api/oauth`, authenticated)
lists a user's linked providers (`GET /linked`), links one after your own
callback exchange (`POST /callback`), or unlinks (`DELETE /{id}`).
`HandleOAuthCallbackAsync` refuses to link a provider account that already
belongs to a **different** user (409). Linked-provider responses never include
the stored access/refresh tokens — only which providers are linked and when.

## Errors

Auth failures return clean status codes (401/409/400) with a short message.
Anything unexpected is caught by [ExceptionMiddleware](../Middleware/ExceptionMiddleware.cs):
an `UnauthorizedAccessException` → 401, anything else → a generic 500
`{ "error": "An unexpected error occurred." }` (full detail is logged
server-side only, never leaked to the client).

## Known gaps

- **No token refresh** — a 7-day JWT simply stops working at expiry; the client
  re-authenticates.
- **No password reset / email verification flow** — `IsVerified` exists on the
  model and is set for OAuth users, but there's no email-confirmation endpoint.
- **No 2FA.**
- **Logout is client-side only** — tokens aren't revocable server-side; the
  client just discards it.
