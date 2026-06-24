# Friends Panel (Frontend)

Documents the current state of the friends panel in the Electron app.
File: [friends.js](../app/js/friends.js)

## Structure

`friends.js` is purely DOM-based (no framework) and controls a panel with
three tabs: **All Friends**, **Pending**, **Add Friend**. It talks to the
backend via [api.js](../app/js/api.js) (`API_BASE_URL =
http://localhost:5278/api`).

`CURRENT_USER_ID` is currently hard-coded to `1` ([friends.js:1](../app/js/friends.js#L1))
— there is no login flow yet that sets the ID dynamically.

## Opening/closing the panel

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

    UI->>API: GET /friendships/1/friends
    API->>Backend: fetch(...)
    alt Success
        Backend-->>API: 200 [Friend...]
        API-->>UI: list
        UI->>UI: re-render friendsList.innerHTML\n(avatar initial, name, online/offline)
    else Error
        Backend-->>API: 4xx/5xx
        API-->>UI: throw Error
        UI->>UI: show error message in panel
    end
```

## Accepting / declining a request

```mermaid
sequenceDiagram
    participant User
    participant UI as friends.js
    participant API as api.js
    participant Backend

    User->>UI: Click ✓ or ✕ on a pending request
    alt Accept
        UI->>API: PATCH /friendships/{id}/accept {userId: 1}
    else Decline
        UI->>API: DELETE /friendships/{id} {userId: 1}
    end
    API->>Backend: fetch(...)
    Backend-->>API: 200/204
    API-->>UI: ok
    UI->>UI: loadPendingRequests() + loadFriends() (refresh)
```

## Adding a friend

```mermaid
sequenceDiagram
    participant User
    participant UI as friends.js
    participant API as api.js
    participant Backend

    User->>UI: Enter user ID, click "Send request"
    UI->>UI: validate parseInt(input)
    alt Invalid ID
        UI->>UI: status text "Please enter a valid user ID."
    else Valid ID
        UI->>API: POST /friendships {senderId: 1, receiverId}
        API->>Backend: fetch(...)
        Backend-->>API: 200/4xx
        API-->>UI: ok / Error
        UI->>UI: status text "Request sent!" or error message
    end
```

## Known mismatches with the backend

These spots likely don't line up 1:1 with the current backend, but are
documented here exactly as the code looks today:

- `loadFriends()` calls `GET /friendships/1/friends` — the backend expects
  `GET /api/friendships` without a user ID in the path (the ID comes from the
  auth token).
- `loadPendingRequests()` calls `GET /friendships/1/pending`, the backend
  expects `GET /api/friendships/pending`.
- `api.js` doesn't send an `Authorization` header, there is no login flow in
  the frontend yet (`login.html` is empty) — `CURRENT_USER_ID` is hard-coded
  as a placeholder for that reason.
