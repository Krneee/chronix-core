# ChronixCore – Backend Overview

The ASP.NET Core API that every ChronixCore client (Windows, Web, Mobile) talks
to. REST for everything request/response, plus one SignalR hub for everything
real-time.

## Tech Stack

| Concern | Choice |
|---|---|
| Framework | ASP.NET Core Web API, **.NET 10** |
| ORM / DB | Entity Framework Core (Pomelo provider) on **MySQL** |
| Realtime | SignalR (one hub, [ChatHub.cs](../Hubs/ChatHub.cs)) |
| Auth | JWT Bearer (HS256) + OAuth 2.0 (Google/GitHub) for external sign-in |
| Passwords | BCrypt |
| Docs | Swagger / Swashbuckle (Development only) |
| Tests | xUnit + EF InMemory + Moq ([../tests/](../../tests/)) |

Entry point: [Program.cs](../Program.cs) — configures DI, the auth/authorization
pipeline, CORS, SignalR, and Swagger, then runs migrations on startup.

## Project structure

```
ChronixCore/ChronixCore/
├── Controllers/      # REST endpoints (one per feature area)
├── Hubs/ChatHub.cs   # all real-time: presence, typing, messages, voice/call signaling
├── Data/MyDbContext.cs  # DbContext + every DTO record + the shared query/permission helpers
├── Model/            # EF entities (users, servers, channels, messages, roles, ...)
├── Services/         # TokenService, ExternalAuthService, AttachmentStorage, claim/SignalR helpers
├── Middleware/       # ExceptionMiddleware (global JSON error shape)
├── Migrations/       # EF Core migrations (applied automatically at startup)
└── docs/             # ← this documentation
```

## Request pipeline (`Program.cs`)

```mermaid
flowchart TD
    A[Request] --> B["ExceptionMiddleware\n(first, so it catches everything below)"]
    B --> C{Development?}
    C -- yes --> D[Swagger UI]
    C -- no --> E[HTTPS redirection]
    D --> F[CORS 'FrontendDev']
    E --> F
    F --> G["UseStaticFiles\n(serves wwwroot/uploads/* attachments)"]
    G --> H[UseAuthentication]
    H --> I[UseAuthorization]
    I --> J["MapHub<ChatHub>('/hubs/chat')"]
    I --> K[MapControllers]
```

Order matters: `ExceptionMiddleware` is first so any downstream throw becomes a
clean JSON body; `UseAuthentication` must precede `UseAuthorization`.

## Authorization model

A **fallback policy** (`RequireAuthenticatedUser`) makes **every** endpoint
require a valid JWT by default — public endpoints must explicitly opt out with
`[AllowAnonymous]` (only [AuthController](../Controllers/AuthController.cs) and
the public invite-preview do). See [AUTHENTICATION.md](AUTHENTICATION.md).

Beyond "is this a valid user", per-server capabilities are checked with
`db.HasPermissionAsync(serverId, userId, permission)` on top of an owner check —
see [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).

## Controllers → docs map

| Controller | Area | Doc |
|---|---|---|
| [AuthController](../Controllers/AuthController.cs), [OAuthController](../Controllers/OAuthController.cs) | login/register, OAuth link | [AUTHENTICATION.md](AUTHENTICATION.md) |
| [ServersController](../Controllers/ServersController.cs), [ChannelsController](../Controllers/ChannelsController.cs), [InvitesController](../Controllers/InvitesController.cs) | servers, channels, invites, bans | [SERVERS.md](SERVERS.md) |
| [DirectMessagesController](../Controllers/DirectMessagesController.cs), [MessagesController](../Controllers/MessagesController.cs) | DMs/groups + channel messages | [DIRECT_MESSAGES.md](DIRECT_MESSAGES.md) |
| [FriendshipController](../Controllers/FriendshipController.cs) | friends | [FRIENDS.md](FRIENDS.md) |
| [RolesController](../Controllers/RolesController.cs) | roles & permissions | [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md) |
| [ChatHub](../Hubs/ChatHub.cs), [VoiceController](../Controllers/VoiceController.cs) | presence, typing, voice/call signaling, TURN | [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) |
| [MessagesController](../Controllers/MessagesController.cs) + [AttachmentStorage](../Services/AttachmentStorage.cs) | image attachments | [ATTACHMENTS.md](ATTACHMENTS.md) |
| [UsersController](../Controllers/UsersController.cs), [NotificationsController](../Controllers/NotificationsController.cs) | account, notifications | see below |

## Data layer

[MyDbContext.cs](../Data/MyDbContext.cs) is unusually central: it holds the
`DbSet`s, **every DTO `record`** (so the API never serializes an EF entity —
`PasswordHash`/OAuth tokens can't leak), and the shared query/permission helper
methods (`GetFriendsAsync`, `GetEffectivePermissionIdsAsync`, `HasPermissionAsync`,
`IsServerMemberAsync`, …). Notable `OnModelCreating` details:

- Composite keys for the join tables (`RolePermission`, `MemberRole`,
  `DirectConversationMember`) and unique indexes (`ServerMember`, `ServerBan`).
- Enums (`UserStatus`, `FriendshipStatus`, `ChannelType`, `InviteStatus`,
  `NotificationType`) are stored **as strings**, not ints.
- A global value converter stamps **every** `DateTime` read back as
  `DateTimeKind.Utc`, so `System.Text.Json` emits the trailing `Z` and clients
  don't misread timestamps as local time.

## Startup migrations & self-healing seeds

On boot `Program.cs` runs `db.Database.Migrate()` (the deployed container has no
`dotnet ef`), then two idempotent fix-ups: `SeedDefaultRoles` gives pre-roles
servers the default "Mitglied" role, and `FixStalePermissionIds` remaps/deletes
permission ids that an earlier catalog drift had left silently non-functional
(see [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md)).

## Account & notifications (no dedicated doc)

- [UsersController](../Controllers/UsersController.cs) — `GET /users`,
  `GET/PATCH /users/{id}`, `PATCH /users/{id}/email`,
  `POST /users/{id}/change-password`, `POST /users/{id}/disable`,
  `DELETE /users/{id}`. All self-only (`id == User.GetUserId()`), no
  `POST /users` (registration goes through auth so the password is hashed).
  Disable is a soft-deactivate that a later login auto-reverses.
- [NotificationsController](../Controllers/NotificationsController.cs) — persisted
  unread notifications (list, mark-read, mark-all, delete) and per-server
  notification settings (mute all/mentions/DMs). Note this is separate from the
  **live** `ReceiveNotification` hub pushes, which aren't persisted here.

## Summary – Completion Status

| Area | Status |
|---|---|
| Auth (email/password + Google/GitHub OAuth) | Working, no refresh/2FA/password-reset |
| Servers, channels, invites (link + direct), bans | Working |
| Messages (channels + DMs/groups), reactions, replies, edit/delete, clear | Working |
| Friends | Working |
| Roles & permissions | Working |
| Voice channels & DM calls (WebRTC signaling relay) | Working (relay only; media is peer-to-peer) |
| Attachments (image, moved from base64→disk) | Working |
| Persisted notifications + per-server mute settings | Working (not wired to every client) |
