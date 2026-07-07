# Direct Messages, Group Chats & the shared Chat screen (Mobile)

Documents 1:1 conversations, group chats, and the single **ChatScreen** that
renders both DMs *and* server channels. Files:
[DirectMessagesScreen.js](../src/screens/DirectMessagesScreen.js) (the DM list +
group creation), [ChatScreen.js](../src/screens/ChatScreen.js) (messaging, the
largest screen along with ServerDetail), API wrappers [dm.js](../src/api/dm.js)
and [messages.js](../src/api/messages.js).

See also: [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for calling inside a DM,
[FRIENDS.md](FRIENDS.md) for the friends list the DM list is built from,
[ATTACHMENTS.md](ATTACHMENTS.md) for images/GIFs.

## One screen for channels and DMs

`ChatScreen` is used for both a server text channel and a direct conversation.
It branches on its `mode` route param and derives a single `isDm` flag; from
there almost everything (rendering, reactions, typing, attachments, edit/delete,
reply) is shared, differing only in *which* API + SignalR group it targets:

| | Channel | DM |
|---|---|---|
| load page | `messagesApi.channel(channelId, {before, limit})` | `dmApi.messages(conversationId, {before, limit})` |
| send | `messagesApi.send(channelId, ...)` | `dmApi.send(conversationId, ...)` |
| reactions | `messagesApi.reactions(channelId, ids)` | `dmApi.reactions(conversationId, ids)` |
| SignalR group | `JoinChannel` / `LeaveChannel` | `JoinConversation` / `LeaveConversation` |
| typing | `StartTyping` / `StopTyping` | `StartTypingDm` / `StopTypingDm` |

## Why a group is not a server

Group chats are deliberately unrelated to servers: no roles, no channels, no
owner — just a `DirectConversation` with `isGroup: true` and a flat member list.
A 1:1 and a group are the *same* backend entity; a 1:1 is just a conversation the
client never lets you add a third person to.

## The DM list

```mermaid
flowchart LR
    A["friendsApi.list()\n(1:1 candidates)"] --> C[DirectMessagesScreen]
    B["dmApi.list()\n(every conversation; filtered to isGroup for the groups section)"] --> C
    C -->|tap a friend| D["navigate Chat { mode:dm, friendId, title }"]
    C -->|tap a group| E["navigate Chat { mode:dm, conversationId, isGroup:true, title }"]
    C -->|"+"| F[group picker → createGroup]
```

A **1:1** is opened by `friendId`, not a conversation id — `ChatScreen` resolves
(or lazily creates) the actual conversation on load via
`dmApi.openConversation(friendId)`, which `POST`s `/dm/conversations` and
**caches the resolved id per friend for the app session** so only the first open
of a given DM pays that extra round trip ([dm.js](../src/api/dm.js)). A **group**
is opened directly by `conversationId`.

## Creating a group

```mermaid
sequenceDiagram
    participant User
    participant UI as DirectMessagesScreen
    participant API as dmApi
    participant Backend as DirectMessagesController

    User->>UI: "+" → multi-select friends, optional group name
    UI->>API: POST /dm/conversations { isGroup:true, groupName, memberIds }
    API->>Backend: fetch(...)
    Backend-->>API: 201 DirectConversationDto
    API-->>UI: group
    UI->>UI: navigate("Chat", { mode:dm, conversationId: group.id, isGroup:true, title })
```

Adding someone to an existing group later is `POST /dm/conversations/{id}/members
{ userId }`; leaving is `DELETE /dm/conversations/{id}/members/{myUserId}`
(`dmApi.leaveGroup`), exposed from the ChatScreen header for groups. Only groups
can be left this way — for a 1:1 you remove/block the friend instead (see
[FRIENDS.md](FRIENDS.md)).

## Loading history — pagination

Opening a chat loads only the newest **page** (`PAGE_SIZE = 20`), newest at the
bottom. Scrolling near the top pages further back with `before: oldestLoadedId`,
keeping the scroll position steady by measuring the inserted content height and
offsetting by it (so the list doesn't jump). Reactions are fetched scoped to just
the currently-loaded message ids (`?messageIds=...`) rather than the whole
history, and merged in as more pages load.

```mermaid
flowchart TD
    A[open chat] --> B["fetch latest page (limit 20)"]
    B --> C["fetch reactions for those ids"]
    C --> D[scrollToEnd]
    E[scroll near top] --> F["fetch { before: oldest.id, limit 20 }"]
    F --> G[prepend + fetch reactions for the new ids]
    G --> H[restore scroll offset by inserted height]
```

## Messages: send, reply, edit, delete, reactions

- **Send** — text and/or a single pending image attachment (see
  [ATTACHMENTS.md](ATTACHMENTS.md)), plus an optional `replyToId`.
- **Reply** — swipe a message bubble right past a threshold (or the Reply
  action) sets `replyTarget`; the next send carries its id as `replyToId`.
- **Edit** — puts the input bar into edit mode for a message id
  (`PUT .../messages/{id}`); **delete** removes it (`DELETE`).
- **Reactions** — `addReaction(messageId, emoji)` / `removeReaction(messageId)`,
  applied optimistically and reconciled from the realtime push.
- **Clear history** — wipes the whole conversation/channel
  (`dmApi.clear` / `messagesApi.clear`), which also frees the base64 image
  attachments weighing down that chat's load time.

## Typing indicator

On each keystroke the screen invokes `StartTyping`/`StartTypingDm` and arms a 2s
timer that fires `StopTyping`/`StopTypingDm` — so "typing" naturally clears after
a short pause without an explicit "stopped" keystroke. Incoming typing events are
kept in `PresenceContext.typingUsers`, keyed by `channel-{id}` / `dm-{id}`, and
rendered live under the message list.

## Starting a call from a chat

The ChatScreen header exposes a call button that calls
`call.startCall(conversationId, isGroup, targetUserIds, title)` — the ring-then-mesh
DM call flow. For a group the targets are the other members; for a 1:1 it's the
single friend. See [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md#dm-calls-1-1-and-group).
