# Friends (Mobile)

Documents the Friends tab. Files: [FriendsScreen.js](../src/screens/FriendsScreen.js),
API wrapper [friendships.js](../src/api/friendships.js).

Unlike the earlier Windows implementation, the mobile app has a real login flow,
so there is **no hard-coded current-user id**; every endpoint derives the caller
from the JWT (see [AUTHENTIFICATION.md](AUTHENTIFICATION.md)), and requests carry
no user id in the path.

## Structure

Three tabs in one screen: **All Friends**, **Pending**, **Add Friend**. The
screen reloads on focus (`useFocusEffect`), fetching both lists in parallel:

```mermaid
flowchart LR
    A[FriendsScreen focus] --> B["friendshipsApi.list()  → GET /friendships"]
    A --> C["friendshipsApi.pending() → GET /friendships/pending"]
    B --> D[All Friends tab]
    C --> E[Pending tab]
```

The Friends tab's badge dot (in the dock, see
[OVERVIEW.md](OVERVIEW.md#navigation--the-dock-tab-bar)) reflects the pending
count, polled independently every 15s.

## Adding a friend; by username

The mobile app adds friends by **username**, not by numeric user id (the Windows
app used a raw id):

```mermaid
sequenceDiagram
    participant User
    participant UI as FriendsScreen
    participant API as friendshipsApi
    participant Backend

    User->>UI: Add tab → type a username → send
    UI->>UI: trim, empty → inline "enter a username"
    UI->>API: POST /friendships/by-username { username }
    API->>Backend: fetch(...)
    alt Success
        Backend-->>API: 200
        API-->>UI: ok → "Request sent!"
    else Error (unknown user, already friends, self, ...)
        Backend-->>API: 4xx + text
        API-->>UI: throw → inline error prefix + message
    end
```

## Accepting / declining a request

```mermaid
sequenceDiagram
    participant User
    participant UI as FriendsScreen
    participant API as friendshipsApi
    participant Backend

    User->>UI: accept (check) or decline (x) on a pending row
    alt Accept
        UI->>API: PATCH /friendships/{id}/accept
    else Decline
        UI->>API: DELETE /friendships/{id}
    end
    Backend-->>API: 200 / 204
    API-->>UI: ok → load() refreshes both lists
```

A `respondingId` guard disables the row's buttons while its request is in flight
so a double-tap can't fire two mutations.

## Removing / blocking a friend

Long-pressing a friend row opens a confirm sheet with two destructive actions; 
both drop the row from local state immediately (optimistic) rather than waiting
for the next refocus:

- **Remove**; `DELETE /friendships/{id}` (same endpoint as declining). The
  backend only checks the caller is a participant, so either side can remove;
  the other user is **not** notified, the row is just deleted for both.
- **Block**; `PATCH /friendships/{id}/block`. Unlike removing, this keeps the
  row but flips its status to `Blocked`, which is what stops the other user from
  re-adding you.

```mermaid
flowchart LR
    A[Long-press friend row] --> B{Choose}
    B -- "Remove friend" --> C["DELETE /friendships/id"]
    B -- "Block user" --> D["PATCH /friendships/id/block"]
    B -- Cancel --> E[dismiss]
    C --> F[remove from local list]
    D --> F
```

## Starting a chat with a friend

A friend row can also open a 1:1 conversation; 
`navigate("Chat", { mode:dm, friendId, title })`. The conversation itself is
resolved/created lazily by `ChatScreen` (see
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md#the-dm-list)). The same remove/block
actions are also reachable from inside the DM's header.
