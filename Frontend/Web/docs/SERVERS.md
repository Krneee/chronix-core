# Servers & Channels (Frontend)

Documents server and channel management in the main window.
File: [renderer.js](../app/js/renderer.js) (this is the largest single
script in the app; server/channel logic lives alongside messaging, voice,
and roles inside it). Byte-for-byte identical to
[Windows' renderer.js](../../Windows/app/js/renderer.js).

See also: [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md) for who's
allowed to do what, [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for voice
channels.

## Data model

A server has exactly one **owner** (`Server.OwnerId`) plus any number of
**members** (`ServerMember`, one row per user including the owner). There is
no separate "admin" concept at the data level, elevated access comes from
either being the owner or holding a role with the right permission (see
ROLES_AND_PERMISSIONS.md). Every server always has at least one text channel,
created automatically alongside a default role when the server itself is created.

```mermaid
flowchart LR
    A[POST /api/servers] --> B[Server row + OwnerId]
    B --> C["ServerMember (owner, JoinedAt=now)"]
    B --> D["Channel 'allgemein' (Position 0)"]
    B --> E["Role 'Mitglied' (IsDefault=true)"]
    E --> F["RolePermission: send_messages, create_invite"]
```

## Selecting / switching servers

`loadServers()` runs once on page load and fetches `/servers/mine`. Clicking
a server icon in the left rail calls `selectServer(server)`, which is the
single place that keeps the whole right-hand UI in sync:

```mermaid
flowchart TD
    A[selectServer server] --> B["showServerView<br/>reveal chat header/messages/input/sidebar"]
    B --> C["isOwner = server.ownerId === me.id"]
    C --> D["loadMyPermissions<br/>GET /servers/id/members/me/permissions"]
    D --> E[update server-name-label, banner, description]
    E --> F[loadServerMembers]
    F --> G[loadChannels]
    G --> H[auto-select the first text channel]
```

If no server is selected (first load, or after leaving/deleting one),
`resetServerView()` does the reverse and swaps in a dedicated empty-state
screen rather than just clearing text in the normal layout. See
[OVERVIEW.md](OVERVIEW.md#main-screen-indexhtml--rendererjs) for why that
distinction matters.

## Creating, editing, deleting a server

All three go through a modal (`#create-server-modal` / `#edit-server-modal`)
rather than a native `window.prompt()`, same reasoning as Windows'
frameless-window UI (a stylable modal that matches the theme beats a plain
system dialog, and neither a browser tab nor a frameless Electron window
gets a nice-looking native prompt anyway). Server icons are stored as small
data-URL thumbnails, not uploaded files. `fileToIconDataUrl()` downsizes the
picked image to ≤128px on a `<canvas>` before it's sent as `iconUrl`.

```mermaid
sequenceDiagram
    participant User
    participant UI as renderer.js
    participant API
    participant Backend as ServersController

    User->>UI: Fill name (+ optional icon), submit
    UI->>UI: fileToIconDataUrl(file), canvas-resize to ≤128px if a file was picked
    UI->>API: POST /servers { name, description, iconUrl, isPublic }<br/>or PUT /servers/{id} { name, description, iconUrl }
    API->>Backend: fetch(...)
    Backend-->>API: 200/201 ServerDto
    API-->>UI: server
    UI->>UI: loadServers() to refresh the rail + re-render the active server's header
```

Deleting cascades on the backend (removes the server, its channels, roles,
members, everything referencing it) and, like leaving, calls
`resetServerView()` on the client afterward.

## Joining, leaving, invites

Three separate ways to end up a member:

- **Public join**: `POST /servers/{id}/members` with no body. Only works if
  `server.IsPublic` is true; blocked if the user is banned.
- **Invite link**: `POST /invites/{code}/join`. Links can be capped
  (`MaxUses`) and expire; the client shows a preview (`GET /invites/{code}`,
  anonymous) before the user commits.
- **Direct invite**: one user invites another by user id
  (`POST /servers/{id}/invites/send`), the recipient sees it in their pending
  invites list and calls `POST /invites/{id}/accept` or
  `DELETE /invites/{id}/decline`.

Leaving is `DELETE /servers/{id}/members/{myUserId}`. If the leaving member
is the owner, the backend auto-transfers ownership to whoever has been a
member the longest (`ORDER BY JoinedAt` among the remaining members) rather
than rejecting the request. See the confirm-dialog wording in
`leaveServer()` for exactly what the user is told before that happens. Leaving
as the sole member is rejected (nobody to hand the server to); the owner can
also explicitly transfer ownership to a specific member from the Roles &
Mitglieder modal without leaving (`PUT /servers/{id}/owner`).

```mermaid
flowchart TD
    A["DELETE /servers/id/members/userId"] --> B{"userId == OwnerId?"}
    B -- no --> C[Remove that ServerMember row]
    C --> D{"removed by someone else?"}
    D -- yes --> E["notify them: kicked (ReceiveNotification)"]
    D -- no --> F[done, normal self-leave]
    B -- yes --> G{"caller == the owner themself?"}
    G -- no --> H[403 Forbid: nobody else can force the owner out]
    G -- yes --> I{"any other member exists?"}
    I -- no --> J["400: delete the server instead"]
    I -- yes --> K["OwnerId = earliest-joined other member"]
    K --> L[remove the old owner's membership]
    L --> M["notify the new owner (ReceiveNotification)"]
```

## Channels

Text and voice channels are both `Channels` rows distinguished by `Type`.
Creating/renaming/deleting requires `manage_channels` (or being the owner),
see [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md). The channel list
re-renders via `loadChannels(serverId)` after any create/rename/delete;
there's no drag-to-reorder yet even though the backend has a `Position` field
for it.

Clicking a text channel joins its SignalR group (`JoinChannel`) and loads the
last 50 messages (`GET /messages/channel/{id}`); clicking a voice channel is
a completely separate flow, see
[VOICE_AND_CALLS.md](VOICE_AND_CALLS.md#server-voice-channels).

## Kicking & banning

Both require `kick_members`/`ban_members` (or owner). Kick is the same
`DELETE /servers/{id}/members/{userId}` endpoint members use to leave
themselves, just called by someone else. Banning
(`POST /servers/{id}/bans/{userId}`) removes the membership *and* adds a
`ServerBan` row so a `JoinServer`/invite-accept is rejected until
`DELETE /servers/{id}/bans/{userId}` (unban). Both push a
`ReceiveNotification` (`kind: "server_removed"`) to the affected user so they
get a toast/inbox item even if they aren't looking at that server.
