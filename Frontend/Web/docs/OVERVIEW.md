# ChronixCore: Web App Overview

## Tech Stack
- **Plain HTML/CSS/JS, no UI framework** (direct DOM manipulation, same as
  the Windows app). **Vite** is only a dev server + static build tool here
  (`vite.config.js`); it does not bundle the app scripts into modules: every
  `<script src="js/....js">` stays a plain, unbundled classic script, copied
  as-is into `dist/js/` via `vite-plugin-static-copy`. CSS (`url()` references
  like the fonts in [theme.css](../app/theme.css)) and the HTML entry points
  themselves *are* processed normally by Vite (hashed, copied to
  `dist/assets/`).
- **Entry point:** same shell architecture as Windows, the browser loads
  `shell.html`, not `index.html` directly. See
  [Shell architecture](#shell-architecture) below.
- **Backend communication:** identical to Windows, REST via
  [api.js](../app/js/api.js) (fetch wrapper, Bearer token from
  `localStorage`) plus a persistent SignalR connection
  (`@microsoft/signalr`) for messages, typing, presence, reactions,
  voice/call signaling, notifications.
- **This app is a near-verbatim copy of the Windows/Electron app's
  renderer code.** `js/*.js`, `html/**`, `style.css`, and `theme.css` are, for
  almost every file, byte-for-byte identical to
  [Frontend/Windows/app](../../Windows/app). There is currently no shared
  package between the two, so a change made in one has to be manually
  re-applied to the other. The only two files that are genuinely different by
  design are `js/oauth.js` and `js/shell.js` (see
  [AUTHENTICATION.md](AUTHENTICATION.md) and
  [Shell architecture](#shell-architecture)).

## Shell architecture

`shell.html` hosts two stacked `<iframe>`s: `#main-frame` (login, then the
server view) and `#overlay-frame` (DMs, settings, anything opened "on top"
of the server view without losing it). This exists so a voice/DM call
started on one page keeps running while the user navigates elsewhere; call
state is tracked in `shell.js` itself and every page talks to it via
`window.postMessage` rather than a normal link/route change. This part is
identical to Windows.

The one real difference: Windows' `shell.html` draws its own custom
titlebar (`#app-titlebar`, minimize/maximize/close buttons wired through
`preload.js`'s `chronixWindow` bridge) because Electron's `BrowserWindow` is
created with `frame: false`. A browser tab already has its own titlebar/tab
chrome, so the Web version of `shell.html` has no titlebar markup at all.
`shell.js` feature-detects this (`if (window.chronixWindow) { ... }`) and
simply skips that whole block when the bridge doesn't exist, rather than
being a separate code path.

## Main Screen (`index.html` + `renderer.js`)

Identical to Windows, see
[Windows' OVERVIEW.md](../../Windows/docs/OVERVIEW.md#main-screen-indexhtml--rendererjs)
for the full layout description and empty-state behavior. `renderer.js` is
byte-identical between the two apps.

## Friends Panel (`friends.js`)

Overlay panel with three tabs (All / Pending / Add), fully wired to
`/friendships`. See [FRIENDS.md](FRIENDS.md).

## Direct Messages Page (`html/directmessages/`, `directmessages.js`)

1:1 conversations and group chats (create, add members, leave), messaging,
reactions, typing, calls (1:1 and group, with mid-call invite escalation),
and the same friend remove/block actions as the Friends panel. See
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md).

## Voice & Calls

Server voice channels and DM calls both use direct WebRTC mesh connections
(no media server), signaled over the same SignalR hub. Runs the same in a
browser tab as in Electron, since it's the same WebRTC/getUserMedia APIs
either way. See [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md).

## Roles & Permissions

Per-server custom roles (name, color, permission checkboxes), assignable to
members; the owner always has every permission implicitly and can transfer
ownership to another member. See
[ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).

## Attachments, Images & GIFs

Files, pasted/dropped images, HEIC photos (auto-converted to JPEG,
client-side), and Giphy GIFs all funnel through one staging to send pipeline
shared between the server and DM views. See [ATTACHMENTS.md](ATTACHMENTS.md)
for a couple of details that differ slightly from Electron (native browser
"Save image as", no custom context menu needed).

## Settings Page (`html/settings/settings.html` + `settings.js`)

A dedicated page (opened in the shell's overlay iframe, not a modal), left
nav with *User Settings* (My Account, Profile, Privacy & Safety) and *App
Settings* (Appearance, Notifications, Language). Account/profile fields,
avatar upload, and account disable/delete are wired to the backend; Privacy,
Appearance, Notifications, and Language are still UI-only. Identical to
Windows, `settings.js` is byte-for-byte the same file.

## Authentication (`html/login/`, `html/register/`, `auth.js`, `oauth.js`)

Email/password (identical to Windows) and Google-only OAuth via a standard
browser Authorization Code + PKCE redirect (no Electron loopback server, no
GitHub, see [AUTHENTICATION.md](AUTHENTICATION.md) for why GitHub is
deferred). Both end in a JWT + user object in `localStorage`. No refresh
flow: a session just stops working once the token expires.

## Language

Same mix of English/German UI copy as Windows, since it's the same HTML,
not yet consistent across the app; the in-app "Language" settings toggle is
decorative and doesn't actually translate anything.

## Typography & theming

Colors mirror the mobile app's 6 themes exactly (`theme.css`). As of the
current feature branch, typography does too: Orbitron (brand wordmark,
uppercase section labels) plus Rajdhani (everything else, default weight
500), self-hosted as `.ttf` under [fonts/](../app/fonts/) rather than pulled
from Google Fonts' CDN. Windows still renders in the OS default (Segoe UI);
this is currently a Web-only visual difference, not yet ported back.

## Testing

**There is currently no automated test suite for the Web app**: no
`tests/` directory, no test script in `package.json`. See
[TESTING.md](TESTING.md) for what that means in practice (most of the
underlying logic *is* covered, just indirectly, by Windows' Vitest suite,
since the files are identical, except for `oauth.js` and `shell.js`'s
web-specific branches, which aren't exercised by any test today).

## Summary: Completion Status

| Area | Status |
|---|---|
| Auth (password + Google OAuth) | Working, no GitHub, no refresh/2FA/reset flow |
| Main chat UI (servers, channels, messages) | Working |
| Direct messages (1:1 + groups) | Working |
| Voice channels & DM calls (1:1 + group) | Working (mesh WebRTC, no SFU) |
| Roles & permissions | Working |
| Friends panel | Working |
| Attachments (files, images, HEIC, GIFs) | Working |
| Settings: account/profile | Working |
| Settings: appearance/notifications/language | UI only, not persisted |
| Search (topbar) | UI only, not wired |
| Automated tests | None yet (see [TESTING.md](TESTING.md)) |
