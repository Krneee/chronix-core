# Messages: Channels, DMs & Group Chats (Backend)

Documents the two message controllers — channel messages and direct
messages/groups — which are near-mirror images of each other. Files:
[MessagesController.cs](../Controllers/MessagesController.cs) (server channels),
[DirectMessagesController.cs](../Controllers/DirectMessagesController.cs) (1:1 +
group DMs), realtime pushes via [ChatHub](../Hubs/ChatHub.cs).

See also: [ATTACHMENTS.md](ATTACHMENTS.md) for the shared image pipeline,
[VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for calls inside a DM.

## Two controllers, one shape

Channel messages and DMs are separate entities (`Message` vs `DirectMessage`,
each with their own attachments + reactions tables) but the controllers are
deliberately parallel — the client can treat them almost identically:

| | Channel ([MessagesController](../Controllers/MessagesController.cs)) | DM ([DirectMessagesController](../Controllers/DirectMessagesController.cs)) |
|---|---|---|
| list (paged) | `GET /api/messages/channel/{id}?before&limit` | `GET /api/dm/conversations/{id}/messages?before&limit` |
| send | `POST /api/messages` | `POST /api/dm/conversations/{id}/messages` |
| edit / delete | `PUT`/`DELETE /api/messages/{id}` | `PUT`/`DELETE /api/dm/messages/{id}` |
| clear all | `DELETE /api/messages/channel/{id}` | `DELETE /api/dm/conversations/{id}/messages` |
| reactions | `GET .../reactions?messageIds`, `POST`/`DELETE /{id}/reactions` | same under `/dm` |
| SignalR group | raw `channelId` | `dm-{conversationId}` |
| realtime events | `ReceiveMessage` / `MessageEdited` / `MessageDeleted` / `ReactionAdded` / `ReactionRemoved` / `ChannelCleared` | `ReceiveDirectMessage` / `DirectMessageEdited` / `DirectMessageDeleted` / `DirectReactionAdded` / `DirectReactionRemoved` / `ConversationCleared` |

DMs additionally reuse the channel controller's `AttachmentInput` type and its
static `ValidateAttachments` helper, so attachment rules are identical.

## Access rules

- **Channels** — must be a `ServerMember` to read; sending also requires the
  `send_messages` permission ([ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md)).
- **DMs** — must be a member of the conversation (`IsMemberAsync`). No roles or
  permissions exist for DMs at all.
- **Edit** — author only. **Delete** — author, or (channels only) a member with
  `delete_messages`. **Clear channel** — always requires `delete_messages`
  regardless of authorship; **clear conversation** — any member.

## Pagination

Both list endpoints return the newest page first and page backward via a
`before` message-id cursor, defaulting to 20 and clamped to `[1, 100]`:

```mermaid
flowchart LR
    A["GET .../messages?limit=20"] --> B["WHERE ... ORDER BY CreatedAt DESC TAKE 20"]
    C["GET .../messages?before=OLDEST_ID&limit=20"] --> D["WHERE Id < before ORDER BY CreatedAt DESC TAKE 20"]
```

This is the backend half of the mobile/desktop "load history in pages" change —
opening a chat no longer pulls its entire history. Reaction endpoints take an
optional `?messageIds=1,2,3` to scope reactions to the page the client currently
has loaded, instead of scanning the whole history on every poll.

## Sending a message → fan-out

```mermaid
sequenceDiagram
    participant Client
    participant Ctl as Messages / DirectMessages controller
    participant DB
    participant Hub as ChatHub

    Client->>Ctl: POST { content, attachments?, replyToId? }
    Ctl->>Ctl: membership (+ send_messages for channels)
    Ctl->>Ctl: ValidateAttachments (text or ≤10MB file required)
    Ctl->>DB: insert message
    Ctl->>DB: AttachmentStorage.Save each attachment (base64 → wwwroot/uploads)
    Ctl->>Hub: group push — ReceiveMessage / ReceiveDirectMessage (full DTO)
    Ctl->>Hub: per-user push — ReceiveNotification to the OTHER members
    Ctl-->>Client: 201 Created + MessageDto
```

Two distinct realtime pushes on send:

1. **Group push** (`ReceiveMessage` / `ReceiveDirectMessage`) — to everyone who
   has *joined* the channel/conversation group, i.e. has it open. Carries the
   full DTO with author name and attachment DTOs, so clients render without a
   second request.
2. **Per-user notification** (`ReceiveNotification`, `kind: "channel"`/`"dm"`) —
   to the other members even if they *haven't* joined that group (they're on a
   different screen). The client decides whether to show a toast. For channel
   messages the controller also parses `@username` mentions
   (`MentionRegex`/`ExtractMentions`) and includes `mentionedUserIds` so the
   client can surface a distinct "mentioned you" alert.

## Group conversations vs. servers

A DM conversation is a `DirectConversation` (`IsGroup` flag) with a flat member
list — no owner, no roles, no channels. A 1:1 and a group are the same entity; a
1:1 is just a two-member, non-group conversation.

- `POST /api/dm/conversations` **resolves-or-creates** a 1:1 (reuses the existing
  conversation between exactly those two users) or creates a group (creator
  always included).
- `POST .../{id}/members` adds someone to a **group** (1:1s are never mutated —
  the client escalates a 1:1 into a new group instead).
- `DELETE .../{id}/members/{userId}` — leave a group; self-only, groups only.
- `PUT /api/dm/conversations/{id}` — rename / re-icon a group; any member (no
  owner concept). Pushes `ConversationUpdated` / `ConversationMemberAdded` /
  `AddedToConversation` so open clients update live.

## Clearing history (attachment bloat)

`DELETE .../messages` (channel or conversation) wipes the whole history with a
single `ExecuteDeleteAsync` (a direct SQL `DELETE`, not loading rows into
memory), cascading attachments/reactions at the DB level. It's the practical fix
for a chat bloated by old base64-inlined attachments — the base64→disk migration
in [AttachmentStorage](../Services/AttachmentStorage.cs) isn't retroactive, so
clearing is the only way to shrink an already-heavy history. See
[ATTACHMENTS.md](ATTACHMENTS.md).
