# Friends Panel (Frontend)

Documents the current friends panel. File: [friends.js](../app/js/friends.js),
byte-for-byte identical to
[Windows' friends.js](../../Windows/app/js/friends.js).

> Windows' own `docs/FRIENDS.md` documents an early implementation pass
> (hard-coded `CURRENT_USER_ID`, no auth header, mismatched endpoint paths)
> that predates the current, token-authenticated `/friendships` API. This
> file describes the code as it actually is today, see
> [AUTHENTICATION.md](AUTHENTICATION.md) for how the Bearer token that every
> call below relies on gets there.

## Structure

`friends.js` is purely DOM-based (no framework), overlaying the chat area
with a panel that has three tabs: **All Friends**, **Pending**, **Add
Friend**. It talks to the backend via [api.js](../app/js/api.js), which
attaches `Authorization: Bearer <chronix_token>` to every request. There is
no hard-coded user id anywhere in this file; the backend derives "who am I"
from the token on every endpoint below.

## Opening/closing the panel

```mermaid
flowchart LR
    A["Click #open-friends-btn"] --> B{Panel active?}
    B -- yes --> C["closeFriendsPanel<br/>show .chat-area again"]
    B -- no --> D["openFriendsPanel<br/>hide .chat-area"]
    D --> E[loadFriends]
    D --> F[loadPendingRequests]
```

## Loading friends

```mermaid
sequenceDiagram
    participant UI as friends.js
    participant API as api.js
    participant Backend

    UI->>API: GET /friendships
    API->>Backend: fetch (Bearer token)
    alt Success
        Backend-->>API: 200 [{ id, friend: { id, displayName, username, status } }...]
        API-->>UI: list
        UI->>UI: render one row per friend<br/>(avatar initial, name, status dot, remove/block buttons)
    else Error
        Backend-->>API: 4xx/5xx
        API-->>UI: throw Error
        UI->>UI: show "Error loading: ..." in the panel
    end
```

Each row is clickable (opens a 1:1 chat via `openChatWithFriend`, which reuses
`selectFriend` if already on the DM page, otherwise navigates to
`directmessages.html?friendId=...`) except for its own remove/block buttons,
which `stopPropagation()` so clicking them doesn't also open the chat.

## Accepting / declining a request

```mermaid
sequenceDiagram
    participant User
    participant UI as friends.js
    participant API as api.js
    participant Backend

    User->>UI: Click accept (check) or decline (x) on a pending request
    alt Accept
        UI->>API: PATCH /friendships/{id}/accept
    else Decline
        UI->>API: DELETE /friendships/{id}
    end
    API->>Backend: fetch(...)
    Backend-->>API: 200/204
    API-->>UI: ok
    UI->>UI: loadPendingRequests() + loadFriends() (refresh both tabs)
```

## Removing / blocking an existing friend

Both actions live on each row in the "All Friends" tab (not the pending
list) and require a `confirm()` first, since both are destructive:

- **Remove**: `DELETE /friendships/{friendshipId}`. Just ends the
  friendship; either side could re-add the other later.
- **Block**: `PATCH /friendships/{friendshipId}/block`. Ends the
  friendship *and* prevents the blocked user from sending a new request,
  the confirm dialog says this explicitly.

Both refresh the friends list afterward; a failure shows a plain `alert()`
with the backend's error message.

## Adding a friend

```mermaid
sequenceDiagram
    participant User
    participant UI as friends.js
    participant API as api.js
    participant Backend

    User->>UI: Type a username, click "Send request"
    alt Empty input
        UI->>UI: status text "Please enter a username."
    else Non-empty
        UI->>API: POST /friendships/by-username { username }
        API->>Backend: fetch(...)
        Backend-->>API: 200 / 4xx
        API-->>UI: ok / Error
        UI->>UI: status text "Request sent!" or "Error: ..."
    end
```

Requests are addressed by **username**, not numeric user id. There's no
"enter a user ID" flow in the current app (that only existed in the
early pass Windows' stale `FRIENDS.md` describes).

## Same file everywhere it's used

This same `friends.js` also powers the DM page's friend-picker rail (see
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md)). `openChatWithFriend()`'s
`typeof selectFriend === "function"` check is exactly how it detects which
context it's running in without needing two copies of the module.
