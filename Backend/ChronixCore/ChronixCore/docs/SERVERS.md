# Servers, Channels & Invites (Backend)

Documents the server domain: servers and their members, channels, invites
(link + direct), ownership transfer, and bans. Files:
[ServersController.cs](../Controllers/ServersController.cs),
[ChannelsController.cs](../Controllers/ChannelsController.cs),
[InvitesController.cs](../Controllers/InvitesController.cs), with query helpers
in [MyDbContext.cs](../Data/MyDbContext.cs).

See also: [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md) for the permission
checks referenced throughout, [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for voice
channels.

## Data model

A `Server` has one **owner** (`OwnerId`) and many **members** (`ServerMember`,
one row per user including the owner, unique on `(ServerId, UserId)`). There is
no "admin" flag at the data level — elevated access is either being the owner or
holding a role with the right permission.

```mermaid
flowchart LR
    A["POST /api/servers"] --> B["Server row + OwnerId = creator"]
    B --> C["ServerMember (owner, JoinedAt=now)"]
    B --> D["Channel 'allgemein' (Text, Position 0)"]
    B --> E["Role 'Mitglied' (IsDefault=true)"]
    E --> F["RolePermission: send_messages, create_invite"]
```

Every new server is bootstrapped in [ServersController.CreateServer](../Controllers/ServersController.cs)
with a default text channel and a default "Mitglied" role, so members can chat
and invite immediately.

## Reading servers

- `GET /api/servers` — public servers only (`GetPublicServersAsync`).
- `GET /api/servers/mine` — every server the caller is a member of. The literal
  `mine` never collides with the `{id:int}` route.
- `GET /api/servers/{id}` — a single server; private servers are visible only to
  members.

## Create / update / delete

- **Create** `POST /api/servers` — any authenticated user; the creator becomes
  owner + first member (see diagram).
- **Update** `PUT /api/servers/{id}` — owner **or** `manage_server`. Only the
  provided fields (name/description/icon) are changed.
- **Delete** `DELETE /api/servers/{id}` — **owner only**; EF cascades remove
  channels, roles, members, messages, etc.

## Membership: join, leave, kick

Three ways to become a member: a public self-join, an invite link, or accepting
a direct invite (see [Invites](#invites)). Leaving and kicking share one
endpoint — `DELETE /api/servers/{id}/members/{userId}` — where passing your own
id is a "leave" and passing someone else's is a "kick".

```mermaid
flowchart TD
    A["DELETE /servers/id/members/userId"] --> B{userId == OwnerId?}
    B -- no --> C{"self, or owner / kick_members holder?"}
    C -- no --> H[403 Forbid]
    C -- yes --> D[remove membership]
    D --> E{removed by someone else?}
    E -- yes --> F["NotifyRemovedAsync → ReceiveNotification 'server_removed' (kicked)"]
    E -- no --> G[plain self-leave, no notification]
    B -- yes --> I{caller == the owner?}
    I -- no --> H
    I -- yes --> J{another member exists?}
    J -- no --> K["400 — delete the server instead"]
    J -- yes --> L["OwnerId = earliest-joined member (ORDER BY JoinedAt)"]
    L --> M[remove old owner's membership]
    M --> N["NotifyNewOwnerAsync → ReceiveNotification 'server_owner_transferred'"]
```

Nobody can force the owner out; when the owner *leaves*, ownership auto-transfers
to the longest-tenured remaining member. The owner can also hand ownership to a
**specific** member without leaving: `PUT /api/servers/{id}/owner
{ newOwnerId }` (owner-only; the new owner must already be a member).

## Bans

`POST /api/servers/{id}/bans/{userId}` (owner or `ban_members`) removes the
membership *and* writes a `ServerBan` row (unique per `(ServerId, UserId)`), so
`IsBannedAsync` then blocks every join path (public join, invite link, direct
invite). `DELETE /api/servers/{id}/bans/{userId}` unbans; `GET .../bans` lists
them. The owner can't be banned. A ban pushes a live `ReceiveNotification`
(`server_removed`, `banned`) to the affected user.

## Channels

Text and voice channels are both `Channels` rows, distinguished by the
`ChannelType` enum (stored as a string). [ChannelsController](../Controllers/ChannelsController.cs):

| Method | Route | Guard |
|---|---|---|
| GET | `/api/servers/{serverId}/channels` | member |
| GET | `/api/channels/{id}` | member of the channel's server |
| POST | `/api/servers/{serverId}/channels` | owner or `manage_channels` |
| PUT | `/api/channels/{id}` | owner or `manage_channels` |
| DELETE | `/api/channels/{id}` | owner or `manage_channels` |

New channels default to the end of the list (`Position = count`). A `Position`
field exists for ordering but there's no reorder endpoint yet. What happens when
a client opens a channel (join its SignalR group, load a page of messages) is in
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md); joining a **voice** channel is in
[VOICE_AND_CALLS.md](VOICE_AND_CALLS.md).

## Invites

[InvitesController](../Controllers/InvitesController.cs) handles two distinct
kinds, both `Invite` rows — a **link invite** (`TargetUserId == null`, has a
`MaxUses`/`UsesCount`) and a **direct invite** (`TargetUserId` set, has a
`Status`).

```mermaid
flowchart TD
    subgraph Link
        A["POST /servers/id/invites (owner/create_invite)\n→ code, MaxUses, ExpiresAt"] --> B["GET /invites/code (AllowAnonymous preview)"]
        B --> C["POST /invites/code/join"]
        C --> D{expired? maxed? banned? already member?}
        D -- ok --> E["add ServerMember; atomic UsesCount++"]
    end
    subgraph Direct
        F["POST /servers/id/invites/send { targetUserId }\n(owner/create_invite)"] --> G["ServerInviteReceived pushed live"]
        G --> H["GET /invites/received"]
        H --> I["POST /invites/id/accept → add member"]
        H --> J["DELETE /invites/id/decline → Status=Declined"]
    end
```

Notable details:

- **Public preview** `GET /api/invites/{code}` is the one `[AllowAnonymous]`
  read here, so a client can show server info before the user commits.
- **Concurrency**: `join` increments `UsesCount` with a conditional
  `ExecuteUpdateAsync` (`WHERE UsesCount < MaxUses`) so two simultaneous joins
  can't blow past the cap.
- **Direct invites** expire in 7 days, can't duplicate a still-pending one, and
  push `ServerInviteReceived` over SignalR so the invitee sees it without a
  reload.
- Every join path re-checks `IsBannedAsync` and existing membership first.

## Member roles & permissions

`GET/PUT /api/servers/{id}/members/{userId}/roles` and
`GET /api/servers/{id}/members/me/permissions` also live in
[ServersController](../Controllers/ServersController.cs) but belong to the roles
story — see [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).
