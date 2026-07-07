# Topbar Quick Search (Frontend)

Documents the Discord-style "quick switcher" bound to the topbar search box.
File: [search.js](../app/js/search.js) (`window.ChronixSearch`), attached
once each from [renderer.js](../app/js/renderer.js) and
[directmessages.js](../app/js/directmessages.js) — both pages have the same
search input in their topbar, so it's one shared module rather than two
copies.

This corrects [OVERVIEW.md](OVERVIEW.md)'s older "Search (topbar) — UI only,
not wired" note: search **is** wired, it's just entirely client-side.

## Client-side only, by design

> There's no backend search endpoint yet, so this only ever searches
> already-loaded data.

`search.js` itself has zero knowledge of servers, channels, DMs, or friends —
it's a generic "type a query, get a results dropdown" component. Each page
supplies its own `getResults(query)` callback that filters whatever it
already has in memory:

| Page | What `getResults` searches |
|---|---|
| `index.html` (renderer.js) | my servers (by name), the active server's text+voice channels (by rendered label), and the DM sidebar list (by name) |
| `directmessages.html` | friends (by display name/username) and existing group conversations (by display name) — not servers/channels, since those aren't loaded on this page |

Each result is `{ icon, label, sub, onSelect }` — `icon` is either an emoji
character like `"#"` for a channel or the initials of a name, `sub` is a
one-line category label ("Server", "Direct Message", "Group", ...), and
`onSelect()` is whatever navigating to that result actually means on that
page (click the channel element, call `selectFriend`/`selectConversation`,
navigate to `directmessages.html?friendId=...`, etc.).

## Interaction

```mermaid
flowchart TD
    A["Ctrl/Cmd+K anywhere on the page"] --> B[focus + select the search input]
    C["input event"] --> D{"query empty?"}
    D -- yes --> E[close the results panel]
    D -- no --> F["getResults(query), capped to the first 8"]
    F --> G[render the dropdown, first result highlighted]
    G --> H["↓ / ↑ move the highlight (clamped, no wraparound)"]
    G --> I["Enter → select the highlighted result"]
    G --> J["Escape / blur → close the panel"]
    G --> K["click a row → select that result"]
```

Result rows use `mousedown` with `preventDefault()` (not `click`) so the
click registers *before* the input's `blur` event would otherwise close the
panel first — the same pattern [MENTIONS.md](MENTIONS.md)'s autocomplete
popup uses for exactly the same reason. Selecting a result clears and blurs
the input and closes the panel before running `onSelect()`.

## Known gaps

- No fuzzy matching — it's a plain case-insensitive substring/`startsWith`
  check, done per-page.
- Only searches what's already rendered/loaded in memory: an unopened
  server's channels, or a friend/conversation that hasn't loaded yet, won't
  show up. There is no backend `/search` endpoint to fall back to.
- Results are capped at 8 with no "show more"/full results view.
