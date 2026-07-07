# @-Mentions (Frontend)

Documents `@name` autocomplete and highlighting in server text channels.
File: [mentions.js](../app/js/mentions.js) (`window.ChronixMentions`), wired
up only from [renderer.js](../app/js/renderer.js) — **server channels only**,
not direct messages (`directmessages.js` never calls this module; a DM is
already addressed to its participants, so there's nothing to `@`-mention).

The module has exactly two entry points and no state of its own beyond one
popup element it creates lazily:

- `attachAutocomplete({ input, getMembers })` — wires the "@" popup to the
  message composer's `<textarea>`/`<input>`.
- `renderText(container, content, members)` — fills `container` with a
  message's text, wrapping any `@handle` that matches a real member in a
  highlighted `<span>`.

A "member" can be either the raw shape the members API returns
(`{ user: { id, username, displayName, avatarUrl } }`) or a plain user
object — `asUser()` unwraps whichever one it's given, so callers don't have
to normalize first.

## Autocomplete while typing

```mermaid
flowchart TD
    A["input event on the composer"] --> B["refresh(): look at text\nbetween the last '@' and the caret"]
    B --> C{"Token matches /@[\\w.-]*$/ ?"}
    C -- no --> Z[close the popup]
    C -- yes --> D["getMembers() → filter by username\nstartsWith/includes or displayName includes\n(case-insensitive, deduped, capped at 8)"]
    D --> E{"Any matches?"}
    E -- no --> Z
    E -- yes --> F["render popup positioned above the input,\nfirst match highlighted as 'active'"]
```

Keyboard handling is registered on `document` in the **capture phase**
specifically so it runs *before* the composer's own "Enter submits the
message" handler — `stopPropagation()` on Arrow/Enter/Tab/Escape while the
popup is open is what stops a mention pick from also sending the message:

| Key | Effect |
|---|---|
| `↓` / `↑` | move the highlighted match (wraps around) |
| `Enter` / `Tab` | accept the highlighted (or explicitly clicked) match |
| `Escape` | close the popup without accepting |

Accepting a match (`accept(user)`) replaces the in-progress `@token` with
`@{username} ` (trailing space) and restores focus/caret to just after the
inserted text. Clicking a popup row uses `mousedown` rather than `click`,
with `preventDefault()`, so the click fires *before* the input's `blur`
event would otherwise close the popup first.

## Rendering: highlighting mentions in a sent message

```mermaid
flowchart LR
    A["renderText(container, content, members)"] --> B["build a lowercase\nusername → user map from members"]
    B --> C["scan content for /@[\\w.-]+/g"]
    C --> D{"handle found in the map?"}
    D -- yes --> E["append a highlighted span:\n'@displayName', title='@username',\nextra '.me' class if it's the current user"]
    D -- no --> F["append the raw '@handle' text unchanged\n(never highlight a non-member)"]
    E --> G[continue scanning]
    F --> G
```

Everything is built with `document.createTextNode`/`createElement` and
`textContent` — never `innerHTML` — so message content can never break out
into markup, the same rule the rest of the app follows for user-controlled
text (see [TESTING.md](TESTING.md#notable-per-module-testing-techniques)).
The "own mention" highlight (`.chronix-mention.me`, a different color) is
whichever user id is in `localStorage.chronix_user` at render time — it's
purely a client-side visual cue, not something the backend tracks per
message.

## Known gaps

- Not available in direct messages, only server channels.
- Matching is by `username` only (the `@token` typed and stored in the raw
  message content) — a user's `displayName` is used purely for what's shown
  in the popup and the highlighted span, never for matching.
- No "mention @everyone/@here" or role-mention support — only individual
  members who are in the `getMembers()` list at popup-open time show up as
  candidates.
