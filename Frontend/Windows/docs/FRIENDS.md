# Friends Panel (Frontend)

Documents the friends overlay panel in the main window. File:
[friends.js](../app/js/friends.js), talking to the backend via
[api.js](../app/js/api.js) (Bearer token from `localStorage`, see
[AUTHENTICATION.md](AUTHENTICATION.md)); there is no hard-coded user id
anywhere in this module; every request is scoped to the caller by the auth
token, server-side.

## Structure

Purely DOM-based (no framework), a panel with three tabs: **All Friends**,
**Pending**, **Add Friend**. Opening it hides the chat area entirely rather
than overlaying it (`openFriendsPanel`/`closeFriendsPanel`), and loads both
lists every time it opens.

```mermaid
flowchart LR
    A[Click #open-friends-btn] --> B{Panel active?}
    B -- yes --> C[closeFriendsPanel\nshow chatArea again]
    B -- no --> D[openFriendsPanel\nhide chatArea]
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
        Backend-->>API: 200 [{ id, friend: { id, username, displayName, status } }, ...]
        API-->>UI: list
        UI->>UI: re-render friends-list\n(avatar initial, name, status dot via statusInfo())
    else Error
        Backend-->>API: 4xx/5xx
        API-->>UI: throw Error
        UI->>UI: show error message in the list
    end
```

`statusInfo()` (defined in [api.js](../app/js/api.js)) maps the numeric
`UserStatus` (0 Offline, 1 Online, 2 Idle, 3 DoNotDisturb) to a CSS class and
label, shared with every other place a presence dot is rendered (server
member lists, DM conversation list).

Clicking a friend row opens a 1:1 chat: if `selectFriend` is already defined
on the page (i.e. we're on `directmessages.html`) it closes the panel and
calls it directly; otherwise it navigates to
`directmessages.html?friendId={id}` (i.e. we're on the main server view,
where the friends panel is an overlay, not the DM page itself).

## Pending requests; accept / decline

```mermaid
sequenceDiagram
    participant User
    participant UI as friends.js
    participant API as api.js
    participant Backend

    UI->>API: GET /friendships/pending
    API-->>UI: [{ id, friend: {...} }, ...] (incoming requests only)
    User->>UI: Click accept (check) or decline (x) on a row
    alt Accept
        UI->>API: PATCH /friendships/{id}/accept
    else Decline
        UI->>API: DELETE /friendships/{id}
    end
    API->>Backend: fetch(...)
    Backend-->>API: 200/204
    API-->>UI: ok
    UI->>UI: loadPendingRequests() + loadFriends() (refresh both)
```

## Sending a friend request

Requests are sent **by username**, not by numeric user id; there's no "find
user by id" flow exposed in this panel:

```mermaid
sequenceDiagram
    participant User
    participant UI as friends.js
    participant API as api.js
    participant Backend

    User->>UI: Enter a username, click "Send request"
    UI->>UI: validate non-empty (trimmed)
    alt Empty
        UI->>UI: status text "Please enter a username."
    else Non-empty
        UI->>API: POST /friendships/by-username { username }
        API->>Backend: fetch(...)
        Backend-->>API: 200/4xx
        API-->>UI: ok / Error (e.g. "User not found.")
        UI->>UI: status text "Request sent!" or "Error: {message}"
    end
```

## Removing / blocking a friend

Both act on the **friendship row's id** (`f.id`), not the friend's user id,
and both ask for confirmation first (`confirm()`; Electron has no native
"are you sure" dialog otherwise):

- **Remove**; `DELETE /friendships/{friendshipId}`. Just ends the
  friendship; either side could re-request afterward.
- **Block**; `PATCH /friendships/{friendshipId}/block`. Ends the
  friendship *and* prevents the blocked user from sending a new request
  (enforced server-side; the client just shows the confirm dialog and
  refreshes the list).

Both buttons live in each friend row's action group and call
`e.stopPropagation()` so clicking them doesn't also trigger
`openChatWithFriend()` on the row itself.

## Known gaps

- No "cancel a request I sent" action; only the *recipient's* pending tab
  has accept/decline; the sender currently has no way to withdraw a request
  from this panel.
- No user search/browse; adding a friend requires knowing their exact
  username.
