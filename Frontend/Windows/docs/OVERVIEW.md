# ChronixCore – Windows App Overview

## Tech Stack
- **Electron** (v42, Windows desktop app), CommonJS, no UI framework — plain HTML/CSS/JS with direct DOM manipulation.
- **Entry point:** [main.js](../app/main.js) opens a `BrowserWindow` (1200×800) loading **`shell.html`**, not `index.html` directly — see [Shell architecture](#shell-architecture) below. `preload.js` bridges the OAuth IPC call into the renderer (`contextIsolation: true`).
- **Backend communication:** REST via [api.js](../app/js/api.js) (fetch wrapper, Bearer token from `localStorage`) plus a persistent SignalR connection (`@microsoft/signalr`) for everything real-time — messages, typing, presence, reactions, voice/call signaling, notifications.
- **No build step.** Every `<script src>` is a plain file; `node_modules` scripts are referenced directly (e.g. `signalr.min.js`, `heic2any.min.js`).

## Shell architecture

`shell.html` hosts two stacked `<iframe>`s — `#main-frame` (login → the
server view) and `#overlay-frame` (DMs, settings — anything opened "on top"
of the server view without losing it). This exists so a voice/DM call
started on one page keeps running while the user navigates elsewhere; call
state is tracked in `shell.js` itself and every page talks to it via
`window.postMessage` rather than a normal link/route change. See
[AUTHENTICATION.md](AUTHENTICATION.md#the-shell-why-postmessage-shows-up-everywhere)
for the full picture — this single design decision is why `postMessage`
shows up in nearly every page's navigation and call code.

## Main Screen (`index.html` + `renderer.js`)

Discord-style layout, backed entirely by real API/SignalR data (no mock data
left):
- **Topbar:** logo, quick search (client-side only, `Ctrl/Cmd+K` — see [SEARCH.md](SEARCH.md)), notification bell/inbox (see [INBOX.md](INBOX.md)), friends button, profile (avatar, status, settings/logout dropdown)
- **Icon rail (left):** the user's servers + "Add server"; a dedicated Direct Messages icon navigates to `directmessages.html`
- **Channel sidebar:** text/voice channels for the selected server, a voice-connection status bar, and a user bar (mic/headset/settings)
- **Chat area:** messages (with `@mention` highlighting/autocomplete, see [MENTIONS.md](MENTIONS.md)), reactions, attachments/GIFs, typing indicator, staged-attachment preview, composer
- **Right sidebar:** pending server invites (always visible) + "About this server" card (name, description, banner, member list) — hidden along with the rest of the in-server layout when no server is selected, replaced by a dedicated empty-state screen (see below)
- **Footer:** direct messages bar with recent DMs

Incoming events also surface as a top-center toast — see
[NOTIFICATIONS.md](NOTIFICATIONS.md).

`renderer.js` is the largest script in the app — server/channel management,
messaging, roles, and server voice channels all live in it. See
[SERVERS.md](SERVERS.md), [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).

### Empty states

The "no server selected" screen used to just be the normal chat layout with
placeholder text in it — which looked broken/half-loaded rather than
intentional. It's now a genuinely different screen: `resetServerView()`
hides the chat header, message list, composer, channel sections, and the
"About this server" card, and shows a dedicated centered `#empty-state`
panel (icon, heading, "+ Server erstellen" button) instead.
`showServerView()` swaps them back once a server is actually selected —
both are called from `selectServer()`/`deleteServer()`/`leaveServer()`.

## Friends Panel (`friends.js`)

Overlay panel with three tabs (All / Pending / Add), fully wired to
`/friendships`. Each friend row also has remove/block actions. See
[FRIENDS.md](FRIENDS.md).

## Direct Messages Page (`html/directmessages/`, `directmessages.js`)

1:1 conversations and group chats (create, add members, leave), messaging,
reactions, typing, calls (1:1 and group, with mid-call invite escalation),
and the same friend remove/block actions as the Friends panel. See
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md).

## Voice & Calls

Server voice channels and DM calls both use direct WebRTC mesh connections
(no media server), signaled over the same SignalR hub. DM calls add a
ring/accept step in front of the mesh join since you can't silently connect
someone's microphone. See [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md).

## Roles & Permissions

Per-server custom roles (name, color, permission checkboxes), assignable to
members; the owner always has every permission implicitly and can transfer
ownership to another member. See
[ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).

## Attachments, Images & GIFs

Files, pasted/dropped images, HEIC photos (auto-converted to JPEG,
client-side), and Giphy GIFs all funnel through one staging → send pipeline
shared between the server and DM views. See [ATTACHMENTS.md](ATTACHMENTS.md).

## Settings Page (`html/settings/settings.html` + `settings.js`)

A dedicated page (opened in the shell's overlay iframe, not a modal), left
nav with *User Settings* (My Account, Profile, Privacy & Safety) and *App
Settings* (Appearance, Notifications, Language). Account/profile fields,
avatar upload, and account disable/delete are wired to the backend.
Appearance ([THEME.md](THEME.md)), Notifications
([NOTIFICATIONS.md](NOTIFICATIONS.md)), and Language
([I18N.md](I18N.md)) are all client-side-persisted and functional
(`localStorage` + a `postMessage` relay through the shell so every open
frame updates live) — only Privacy & Safety is still UI-only. Closing
returns to whichever page opened it (server view or DM view), tracked via a
`sessionStorage` flag rather than being hardcoded.

## Authentication (`html/login/`, `html/register/`, `auth.js`, `oauth.js`)

Email/password and Google/GitHub OAuth (PKCE + a main-process browser/loopback
dance), both ending in a JWT + user object in `localStorage`. No refresh
flow — a session just stops working once the token expires. See
[AUTHENTICATION.md](AUTHENTICATION.md).

## Language

UI copy is a mix of English (older screens) and German (everything added
more recently, matching the primary user's language) — not yet
consistent across the app. The Language toggle itself works (see
[I18N.md](I18N.md)): it re-translates every `data-i18n`-tagged element and
every `t(key)` call live, and persists the choice across frames. The
remaining mixed-language feel is a coverage gap — older screens simply
haven't had their strings moved onto `data-i18n`/`t()` yet, not the switch
failing to apply.

## Testing

`app/tests/` has a Vitest + jsdom unit test per script in `js/`, enforcing a
90% coverage floor (lines/statements/functions/branches) via `npm run
coverage`. See [TESTING.md](TESTING.md) for how browser-global scripts are
made testable under Node, the shared jsdom polyfills, and why
`main.js`/`preload.js` (Electron main-process code) are intentionally left
out of that coverage gate.

## Summary – Completion Status

| Area | Status |
|---|---|
| Auth (password + Google/GitHub OAuth) | Working, no refresh/2FA/reset flow |
| Main chat UI (servers, channels, messages) | Working |
| Direct messages (1:1 + groups) | Working |
| Voice channels & DM calls (1:1 + group) | Working (mesh WebRTC, no SFU) |
| Roles & permissions | Working |
| Friends panel | Working |
| Attachments (files, images, HEIC, GIFs) | Working |
| Settings — account/profile | Working |
| Settings — appearance/notifications/language | Working (client-side persisted, see [THEME.md](THEME.md)/[NOTIFICATIONS.md](NOTIFICATIONS.md)/[I18N.md](I18N.md)) |
| Settings — privacy & safety | UI only, not persisted |
| Search (topbar) | Working (client-side only, no backend endpoint — see [SEARCH.md](SEARCH.md)) |
| Notification inbox (bell icon) | Working, in-memory only (see [INBOX.md](INBOX.md)) |
| @-mentions (server channels) | Working (see [MENTIONS.md](MENTIONS.md)) |
