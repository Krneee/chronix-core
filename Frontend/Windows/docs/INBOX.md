# Notification Inbox (Frontend)

Documents the bell-icon dropdown in the topbar — a running, in-memory list of
things that happened while you weren't looking (channel/DM messages, friend
requests, server invites, kicks/bans, ownership transfers). File:
[inbox.js](../app/js/inbox.js) (`window.ChronixInbox`), wired up from
[renderer.js](../app/js/renderer.js) and
[directmessages.js](../app/js/directmessages.js). See also
[NOTIFICATIONS.md](NOTIFICATIONS.md) for the top-center toast that usually
fires alongside an inbox item for the same event.

## Not backed by the server

There is no `/inbox` or `/notifications` endpoint — `ChronixInbox` is a pure
client-side module with an in-memory `items` array (capped at 50, oldest
dropped first). It only ever knows about events that arrive over the live
SignalR connection while the page is open; reloading the page empties it,
and there's no way to see something that happened while the app was closed
except through whatever *other* system already persists it (channel history,
the pending-invites list, etc.). The inbox is a live activity feed, not a
notification history.

## Wiring: who calls `addItem`

`renderer.js` and `directmessages.js` each hook the same SignalR events and
translate them into inbox items with a `label` and an `onClick`:

| Hub event | `label` | `onClick` |
|---|---|---|
| `ReceiveNotification` (`kind: "channel"`) | `#{channelName}` (or the server name if the channel isn't in the currently-loaded list) | click the matching channel in the sidebar |
| `ReceiveNotification` (`kind: "dm"`) | "Direct message" | navigate to that conversation |
| `ReceiveNotification` (`kind: "server_removed"`) | "Kicked from …" / "Banned from …" | no-op (nothing to navigate to) |
| `ReceiveNotification` (`kind: "server_owner_transferred"`) | "Now owner of …" | no-op |
| `FriendRequestReceived` | "Friend Request" | open the Friends panel on the Pending tab |
| `ServerInviteReceived` | "Server Invite: {server}" | no-op (the invite already shows in the always-visible pending-invites sidebar) |

Every one of these first checks `n.authorId === me.id` and bails — you never
get an inbox item (or a toast) for your own action.

```mermaid
sequenceDiagram
    participant Hub as SignalR
    participant Page as renderer.js / directmessages.js
    participant Inbox as inbox.js

    Hub-->>Page: ReceiveNotification / FriendRequestReceived / ServerInviteReceived
    Page->>Page: maybeNotify(n) — top-center toast (see NOTIFICATIONS.md)
    Page->>Page: build { authorName, label, onClick } for this event kind
    Page->>Inbox: ChronixInbox.addItem({ authorName, label, time, onClick })
    Inbox->>Inbox: items.unshift(item); items.length > 50 → pop() the oldest
    Inbox->>Inbox: unread++ → badge text/visibility updated
```

## Opening the panel

```mermaid
flowchart TD
    A[Click the bell] --> B{Panel already open?}
    B -- yes --> C[close(): remove panel from the DOM]
    B -- no --> D["open(): unread = 0, hide badge,\nbuild panel, position it under the bell,\nrenderList()"]
    D --> E[Click outside the panel or the bell] --> C
    D --> F["Click '×' (close) in the panel header"] --> C
    D --> G["Click 'Clear' → clearAll(): empty items[], re-render"] 
```

Opening resets the unread badge to 0 immediately (viewing the list counts as
"seen"), independent of whether the user actually reads every item.
`formatTime()` renders each item's timestamp as "just now" / "N min ago" /
a same-day clock time / a `DD.MM` date, localized via
[I18N.md](I18N.md) and the current `ChronixI18n` locale (`de-DE` vs
`en-US`).

## Rendering safety

`renderList()` builds each row's inner HTML via a template string, but
runs `authorName`/`label` through a local `esc()` helper (sets
`textContent` on a scratch `<div>` and reads back `innerHTML`) before
interpolating them — the same "never trust content that ultimately comes
from another user" rule the rest of the app follows for message
content/display names (see [TESTING.md](TESTING.md#notable-per-module-testing-techniques)
for how this is asserted in tests).

## Known gaps

- Nothing survives a page reload — the badge count and list both start
  empty again every time `index.html`/`directmessages.html` loads.
- No per-item dismiss — `clearAll()` is all-or-nothing.
