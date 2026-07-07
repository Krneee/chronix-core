# Direct Messages & Group Chats (Frontend)

Documents the dedicated DM page: 1:1 conversations and group chats, which
share the same conversation model and almost all of the same code path.
File: [directmessages.js](../app/js/directmessages.js), page:
[directmessages.html](../app/html/directmessages/directmessages.html).
This file is byte-for-byte identical to
[Windows' directmessages.js](../../Windows/app/js/directmessages.js).

See also: [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for calling inside a DM,
[FRIENDS.md](FRIENDS.md) for the friends list this page's rail is built from.

## Why this is not a server

The user explicitly wanted group chats to feel unrelated to servers: no
roles, no channels, no owner, just a `DirectConversation` row
(`IsGroup: true/false`) with a flat list of `DirectConversationMember`s. A
1:1 and a group are the *same* backend entity; a 1:1 is simply a group-shaped
conversation with exactly two members that the client never lets you add a
third person to directly (see [escalation](#escalating-a-1-1-into-a-group)
below for how that actually happens).

## Conversation state

```mermaid
flowchart LR
    A["friends[] from /friendships<br/>(1:1 candidates + display data)"] --> C[renderDmRail]
    B["conversations[] from /dm/conversations<br/>(every 1:1 + group the user is in)"] --> C
    C --> D["Click a friend avatar to selectFriend(friendId)<br/>(creates the 1:1 conversation if it doesn't exist yet)"]
    C --> E["Click a group avatar to selectConversation(id)"]
    D --> F[selectConversation]
    E --> F
    F --> G["activeConversation / activeConversationId<br/>+ activeFriendId (null for groups)"]
```

`selectConversation` is the single place that updates the header, joins the
conversation's SignalR group (`JoinConversation`), and loads history. It
mirrors `selectServer` in [SERVERS.md](SERVERS.md) closely on purpose.

## Creating a group

```mermaid
sequenceDiagram
    participant User
    participant UI as directmessages.js
    participant API
    participant Backend as DirectMessagesController
    participant Hub as ChatHub

    User->>UI: Click "+" in the DM rail
    UI->>UI: openFriendPicker (multi-select from friends[], optional group name)
    User->>UI: pick 2+ friends, confirm
    UI->>API: POST /dm/conversations { isGroup: true, memberIds, groupName }
    API->>Backend: fetch(...)
    Backend-->>API: 201 DirectConversationDto
    API-->>UI: convo
    UI->>UI: conversations.push(convo), renderDmRail(), selectConversation(convo.id)
```

Adding someone to an *existing* group later is a separate, smaller endpoint:
`POST /dm/conversations/{id}/members`, gated to `IsGroup` conversations only.
The backend pushes `ConversationMemberAdded` (to everyone already in it) and
`AddedToConversation` (to the new member specifically) over SignalR so every
open client updates without a manual refresh.

## Escalating a 1:1 into a group

This is the "invite a friend into your call and it becomes a group" feature.
It's driven from the call UI (see
[VOICE_AND_CALLS.md](VOICE_AND_CALLS.md#escalating-a-1-1-call-into-a-group-call)),
but the conversation side of it lives here: `inviteFriendToCall()` calls the
exact same `POST /dm/conversations { isGroup: true, memberIds }` a manual
"create group" does. There's no special "convert this 1:1" endpoint. The 1:1
conversation itself is untouched and keeps existing alongside the new group.

## Leaving a group

```mermaid
flowchart LR
    A["dm-options-menu, 'Gruppe verlassen'"] --> B{In a call in this group?}
    B -- yes --> C[endCall first]
    B -- no --> D["DELETE /dm/conversations/id/members/myUserId"]
    C --> D
    D --> E[remove from local conversations, reset header/rail]
```

Only groups can be left this way (`RemoveMember` 400s for a 1:1; you'd
remove/block the friend instead, see [FRIENDS.md](FRIENDS.md)). There's no
equivalent "delete the whole group for everyone", a group just fades out
once everybody has left it.

## Messages, reactions, typing, attachments

All handled the same way as server channel messages
(`sendMessage`/`appendMessage`/`renderMessageReactions`) but against
`/dm/conversations/{id}/messages` and the `dm-{conversationId}` SignalR
group instead of a channel id. See
[ATTACHMENTS.md](ATTACHMENTS.md) for the staging/GIF/HEIC pipeline, which is
identical between the server view and this page (both load the same shared
[compose.js](../app/js/compose.js) / [gif.js](../app/js/gif.js) modules).

## Removing / blocking a friend from inside a DM

The `⋯` menu in the DM header exposes "Freund entfernen" and "Nutzer
blockieren" for 1:1 conversations (hidden for groups, where "Gruppe
verlassen" takes their place instead). These call the same
`/friendships/{id}` endpoints the Friends panel uses; see
[FRIENDS.md](FRIENDS.md).

## Being reachable from the server view

The server view (`index.html`) never renders DM UI itself. The DM icon in
its rail just navigates to `directmessages.html`, and an incoming call ring
received while on the server view is handed off via `sessionStorage` (see
[VOICE_AND_CALLS.md](VOICE_AND_CALLS.md#ringing-while-on-the-server-view)).
Both pages independently guard on `chronix_token`, see
[AUTHENTICATION.md](AUTHENTICATION.md#session-persistence--route-guards).
