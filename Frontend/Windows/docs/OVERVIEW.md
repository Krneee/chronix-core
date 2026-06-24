# ChronixCore – Frontend Overview

## Tech Stack
- **Electron** (v42, Windows desktop app), CommonJS, no UI framework — plain HTML/CSS/JS with direct DOM manipulation.
- **Entry point:** [main.js](../app/main.js) opens a `BrowserWindow` (1200×800) and loads `index.html`. `preload.js` is currently empty.
- **Backend communication:** via [api.js](../app/js/api.js), a thin fetch wrapper against `http://localhost:5278/api` (GET/POST/PATCH/DELETE).

## Main Screen (`index.html` + `renderer.js`)
Discord-style layout, currently running on **mock data** (no real chat backend call):
- **Topbar:** logo, search, notifications icon, friends button, profile (avatar + online status)
- **Icon rail (left):** list of servers as icons (Direct Messages, Phoenix Hub, Gaming Server, Dev Server, Book Club, Nature Hub) + "Add server"
- **Channel sidebar:** text channels (general, announcements, projects, design, feedback, support) and voice channels (Lounge, Gaming, Meeting), plus a user bar with mic/headset/settings buttons
- **Chat area:** message history with date dividers, code blocks, reactions (emojis), input field at the bottom
- **Right sidebar:** server info (name, description, member count, online count, channel count) + member list with status
- **Footer:** direct messages bar with a list of recent DMs

All content (messages, members, DMs) comes from static JS objects in `renderer.js` — no connection to a messaging API yet.

## Friends Panel (`friends.js`)
A dedicated panel overlaying the chat area, with three tabs:
- **All Friends** – list of accepted friends (avatar, name, online/offline)
- **Pending** – incoming requests with accept/decline buttons
- **Add** – form to send a request by user ID

This is the only area that already makes **real API calls** (`/friendships`), though still with a few mismatches against the backend (see `docs/FRIENDS.md`) and no auth header.

## Settings Page (`html/settings/settings.html` + `settings.js`)
A dedicated page (not a modal), opened via the gear button in the user bar (navigates via `window.location.href`). Structure:
- **Left navigation** with two groups: *User Settings* (My Account, Profile, Privacy & Safety) and *App Settings* (Appearance, Notifications, Language), with a logout button at the bottom
- **My Account:** account card (avatar, name, tag), fields for username/email/password, danger zone (disable/delete account)
- **Profile:** display name, pronouns, "about me" text
- **Privacy & Safety:** toggles for friend requests, DMs from server members, 2FA button
- **Appearance:** theme selection (dark/light), message density (standard/compact)
- **Notifications:** toggles for desktop notifications, sounds, mentions-only
- **Language:** dropdown (English/Deutsch)
- Closes via ESC button or Escape key → `window.history.back()`

All fields are currently static/non-functional (no persistence, no API connection) — UI only.

## Direct Messages Page (`html/directmessages/directmessages.html`)
Still completely empty (just boilerplate HTML) — placeholder for a future dedicated DM view.

## Login / Register (`html/login/`, `html/register/`)
Both pages are just boilerplate (empty `<body>`) — there is **no login or registration flow** in the frontend yet, even though the backend (`/api/auth/register`, `/api/auth/login`) is already ready for it.

## Language
The entire frontend was switched from German to English (UI text, mock data, status messages, channel names).

## Summary – Completion Status

| Area | Status |
|---|---|
| Main chat UI | Layout done, data is mock only |
| Friends panel | UI done, API partially connected (with bugs) |
| Settings | UI done, no functionality |
| Direct messages page | Empty |
| Login/Register | Empty |
| Auth/token handling | Missing entirely in the frontend |
