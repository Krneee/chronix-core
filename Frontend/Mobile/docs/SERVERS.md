# Servers & Channels (Mobile)

Documents server and channel management. Files:
[ServersScreen.js](../src/screens/ServersScreen.js) (the grid of servers you're
in + pending invites), [ServerDetailScreen.js](../src/screens/ServerDetailScreen.js)
(a single server: channels, members, settings; the largest screen in the app),
API wrappers [servers.js](../src/api/servers.js) and [channels.js](../src/api/channels.js).

See also: [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md) for who's allowed
to do what, [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for voice channels.

## Data model

A server has exactly one **owner** (`Server.OwnerId`) plus any number of
**members** (one row per user including the owner). Elevated access comes from
either being the owner or holding a role with the right permission (see
ROLES_AND_PERMISSIONS.md); there is no separate "admin" concept at the data
level. Every server is created with a default text channel and a default role.

## The two screens

```mermaid
flowchart LR
    A["ServersScreen\n(grid of servers/mine + pending invites)"] -->|tap a card| B["ServerDetailScreen\n(serverId, serverName, ownerId via route params)"]
    A -->|long-press a card| C{Am I the owner?}
    C -- yes --> D["Edit/Delete modal"]
    C -- no --> E["Leave-server confirm"]
    B -->|tap a text channel| F["ChatScreen (mode: channel)"]
    B -->|tap a voice channel| G["join voice (VoiceContext)"]
    B -->|owner: Settings gear → Roles| H["RolesScreen"]
```

Both screens reload on focus (`useFocusEffect`) rather than only once on mount,
so returning from a detail screen always shows fresh data. `ServersScreen` also
listens for a live `server_removed` notification (a kick/ban arriving over
SignalR while you're looking at the grid) and drops that card immediately instead
of leaving a stale one that would error when tapped.

## Creating, editing, deleting a server

Server icons are stored as base64 `data:` URLs, not uploaded files; the OS image
picker returns the image already base64-encoded and square-cropped
(`captureImageAsDataUrl`, see [ATTACHMENTS.md](ATTACHMENTS.md)), and that string
is sent verbatim as `iconUrl`.

```mermaid
sequenceDiagram
    participant User
    participant UI as ServersScreen
    participant API as serversApi
    participant Backend as ServersController

    User->>UI: "Create", type a name (+ optional icon), submit
    UI->>API: POST /servers { name, iconUrl, isPublic:false }
    API->>Backend: fetch(...)
    Backend-->>API: 201 ServerDto
    API-->>UI: server
    UI->>UI: load() to refresh the grid
    UI->>UI: navigate("ServerDetail", { serverId, serverName, ownerId })
```

Editing (`PUT /servers/{id}`) and deleting (`DELETE /servers/{id}`) live in the
long-press modal, owner-only. Deleting cascades on the backend (channels, roles,
members, messages) and removes the card from local state. Creating requires a
name of at least 2 characters (checked client-side before the request).

## Joining & leaving

- **Invite (received)**; the only join path surfaced in the mobile UI is
  accepting a **direct invite**: it shows up as a banner on `ServersScreen`
  (`GET /invites/received`) with Accept (`POST /invites/{id}/accept`) / Decline
  (`DELETE /invites/{id}/decline`). Public-join-by-link isn't wired into a mobile
  screen.
- **Sending an invite**; from `ServerDetailScreen`, an owner/member with
  `create_invite` picks a friend and calls `POST /servers/{id}/invites/send
  { targetUserId }`; the recipient sees the banner above.
- **Leaving**; `DELETE /servers/{id}/members/{myUserId}`. The same endpoint
  serves "leave" (pass your own id) and "kick" (pass someone else's), which is
  why [servers.js](../src/api/servers.js) aliases it as both `leave` and `kick`.

```mermaid
flowchart TD
    A["DELETE /servers/id/members/userId"] --> B{userId == OwnerId?}
    B -- no --> C[remove that membership]
    C --> D{removed by someone else?}
    D -- yes --> E["notify them (ReceiveNotification: server_removed)"]
    D -- no --> F[normal self-leave]
    B -- yes --> G{caller == the owner?}
    G -- no --> H[403, nobody can force the owner out]
    G -- yes --> I{another member exists?}
    I -- no --> J[400, delete the server instead]
    I -- yes --> K[ownership auto-transfers to earliest-joined member]
```

The owner can also hand ownership to a *specific* member without leaving, from
the members list in `ServerDetailScreen` (`PUT /servers/{id}/owner
{ newOwnerId }`); see [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).

## Channels

Text and voice channels are both `Channels` rows distinguished by `Type`
(`0` = text, `1` = voice). The client detects a voice channel with
`c.type === "Voice" || c.type === 1` (the backend can serialize the enum either
way). Creating/renaming/deleting requires `manage_channels` or being the owner;
the channel list re-renders via `channelsApi.list(serverId)` after each change.

- **Text channel tap** → `navigate("Chat", { mode: channel, channelId, serverId })`,
  which joins the channel's SignalR group and loads the latest page of messages; 
  see [DIRECT_MESSAGES.md](DIRECT_MESSAGES.md) (ChatScreen is shared).
- **Voice channel tap** → `voice.joinVoiceChannel(channel.id, channel.name)`; a
  completely separate flow, see [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md#server-voice-channels).

## Members: kicking & banning

From the members list in `ServerDetailScreen`, gated by permission
(see [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md)):

- **Kick**; `DELETE /servers/{id}/members/{userId}` (`kick_members`/owner); 
  same endpoint as leaving, called for someone else.
- **Ban**; `POST /servers/{id}/bans/{userId}` (`ban_members`/owner) removes the
  membership *and* records a ban so they can't rejoin until
  `DELETE /servers/{id}/bans/{userId}` (unban). The bans list is loaded on demand
  (`GET /servers/{id}/bans`).

Both push a `ReceiveNotification` (`kind: "server_removed"`) to the affected user
so they get an in-app toast/alert and their `ServersScreen` drops the server even
if they weren't looking at it.
