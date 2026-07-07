# Friendships (Backend)

Documents the friend system. File:
[FriendshipController.cs](../Controllers/FriendshipController.cs), query helpers
`GetFriendsAsync` / `GetPendingRequestsAsync` in
[MyDbContext.cs](../Data/MyDbContext.cs).

## Data model

A `Friendship` is a single directed row — a `SenderId`, a `ReceiverId`, and a
`FriendshipStatus` (`Pending` → `Accepted`, or `Blocked`, stored as a string).
There's only ever **one** row per pair of users, in whichever direction the first
request went; both endpoints and queries look at both directions
(`SenderId == me OR ReceiverId == me`). The caller is always taken from the JWT
(`User.GetUserId()`), never from the request body.

## Reading

- `GET /api/friendships` — accepted friends. `GetFriendsAsync` returns the
  **other** person in each row (whichever of sender/receiver isn't you), so the
  client always renders "the friend".
- `GET /api/friendships/pending` — incoming requests only
  (`ReceiverId == me && Status == Pending`).

## Sending a request

Two ways in — by user id (`POST /api/friendships`) or by username
(`POST /api/friendships/by-username`, which the mobile app uses). Both do the
same checks and create the same `Pending` row:

```mermaid
sequenceDiagram
    participant Client
    participant Ctl as FriendshipController
    participant DB
    participant Hub as ChatHub

    Client->>Ctl: POST /friendships { receiverId }  OR  /by-username { username }
    Ctl->>Ctl: reject self-request (400)
    Ctl->>DB: receiver exists? (404 if not)
    Ctl->>DB: any existing row between the two? (409 if so)
    Ctl->>DB: insert Friendship (Pending)
    Ctl->>Hub: FriendRequestReceived → the receiver (live)
    Ctl-->>Client: 201 { id, status, createdAt }
```

The duplicate check is symmetric, so you can't send a second request in either
direction once any row exists (pending, accepted, or blocked). A successful
request pushes `FriendRequestReceived` to the receiver over SignalR so it shows
up without a reload.

## Responding & removing

```mermaid
flowchart TD
    A["PATCH /friendships/id/accept"] --> A1{caller == ReceiverId?}
    A1 -- no --> F[403]
    A1 -- yes --> A2{Status == Pending?}
    A2 -- no --> B4[400]
    A2 -- yes --> A3[Status = Accepted]

    B["PATCH /friendships/id/block"] --> B1{caller is a participant?}
    B1 -- no --> F
    B1 -- yes --> B2[Status = Blocked]

    C["DELETE /friendships/id"] --> C1{caller is a participant?}
    C1 -- no --> F
    C1 -- yes --> C2[row removed]
```

- **Accept** — receiver only, and only while `Pending`.
- **Block** — either participant; flips the row to `Blocked` and **keeps** it,
  which is what stops the other user from re-adding you (the symmetric duplicate
  check above then always fires). There's no dedicated unblock endpoint —
  removing the row (`DELETE`) is how you get back to a clean slate.
- **Decline / remove** — the same `DELETE /api/friendships/{id}` serves both
  (declining a pending request and un-friending an accepted one). Deleting never
  notifies the other side; the row just disappears for both.

## Known gaps

- **No explicit unblock** — you delete the blocked row instead, which then also
  allows a fresh request.
- **Blocking is symmetric-by-effect, not enforced elsewhere** — it prevents new
  friend requests via the duplicate check, but the backend doesn't separately
  gate DMs or mentions on block status.
- Accept/block/remove don't emit a realtime event (only the initial request
  does), so the other side sees the change on its next refetch.
