# ChronixCore – Mobile App Overview

## Tech Stack
- **Expo / React Native** (SDK 54), plain JavaScript (no TypeScript), function
  components + hooks. No Redux — cross-cutting state lives in a handful of React
  **contexts** (see [Provider tree](#provider-tree)).
- **Entry point:** [App.js](../App.js) loads the custom fonts (Orbitron for
  titles, Rajdhani for body — the latter is monkey-patched onto `Text`/`TextInput`
  as the global default), then mounts the provider tree around a
  [`NavigationContainer`](https://reactnavigation.org/) and [RootNavigator](../src/navigation/RootNavigator.js).
- **Backend communication:** REST via [api.js](../src/api/api.js) (a `fetch`
  wrapper that attaches the Bearer token from `AsyncStorage` and centralises the
  base URL, a 10s timeout, and 401 auto-logout) plus a single persistent SignalR
  connection (`@microsoft/signalr`) owned by [PresenceContext](../src/realtime/PresenceContext.js)
  for everything real-time — messages, typing, presence, reactions, notifications,
  and voice/call signaling.
- **Navigation:** `@react-navigation` — a bottom **tab** navigator ([AppTabs.js](../src/navigation/AppTabs.js))
  with one native-stack per tab, so detail screens (Chat, ServerDetail, Roles)
  push on top of a tab and take over the full screen.

## Provider tree

`App.js` nests the contexts in a fixed order because each layer depends on the
ones above it:

```mermaid
flowchart TD
    A[SafeAreaProvider] --> B[ThemeProvider]
    B --> C[AuthProvider]
    C --> D[LanguageProvider]
    D --> E[PresenceProvider]
    E --> F[VoiceProvider]
    F --> G[CallProvider]
    G --> H[NavigationContainer → RootNavigator]
    G --> I[NotificationToast — app-wide DM/mention toast]
    G --> J[IncomingCallOverlay — app-wide ring UI]
```

- **ThemeProvider** ([ThemeContext.js](../src/theme/ThemeContext.js)) — five
  color palettes, persisted per device in `AsyncStorage`.
- **AuthProvider** ([AuthContext.js](../src/auth/AuthContext.js)) — the signed-in
  user; makes everything below it conditional on being logged in. See
  [AUTHENTIFICATION.md](AUTHENTIFICATION.md).
- **LanguageProvider** ([LanguageContext.js](../src/i18n/LanguageContext.js)) —
  `t(key, vars)` translation lookup, English + German, persisted per device.
  Unlike the Windows app (where the toggle is decorative), the mobile language
  toggle actually translates the UI.
- **PresenceProvider** — owns the one SignalR connection and re-exposes it as
  `hubConnection`; VoiceProvider and CallProvider both attach their hub listeners
  to *this* single socket rather than opening their own.
- **VoiceProvider / CallProvider** — server voice channels and DM calls
  respectively; each also mounts a hidden WebRTC engine (see
  [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md)).

## Navigation & the dock tab bar

`RootNavigator` shows a spinner while the session is restored, then swaps between
the auth stack (Login/Register) and [AppTabs](../src/navigation/AppTabs.js) based
on whether `user` is set — see
[AUTHENTIFICATION.md](AUTHENTIFICATION.md#session-persistence--route-guards).

`AppTabs` replaces React Navigation's default tab bar with a custom **dock**
(`DockTabBar`): five tabs (Servers, Messages, Friends, Alerts, Settings) with red
badge dots for pending friend requests, server invites, and unseen @mentions
(polled every 15s + fed live from PresenceContext). On full-screen routes
(`Chat`, `ServerDetail`, `Roles`) the dock hides so it never overlaps the chat
input — but it's kept mounted and toggled via `display:none` so it reappears
instantly instead of remounting. An `ActiveCallBar` renders just above the dock
whenever a voice channel or DM call is active, and stays visible even on the
full-screen routes so a call is always reachable.

## Screens

| Tab / Screen | File | Doc |
|---|---|---|
| Servers list → detail → channels/roles | [ServersScreen](../src/screens/ServersScreen.js), [ServerDetailScreen](../src/screens/ServerDetailScreen.js) | [SERVERS.md](SERVERS.md) |
| Roles editor | [RolesScreen](../src/screens/RolesScreen.js) | [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md) |
| Direct messages & groups | [DirectMessagesScreen](../src/screens/DirectMessagesScreen.js) | [DIRECT_MESSAGES.md](DIRECT_MESSAGES.md) |
| Chat (channel + DM, shared) | [ChatScreen](../src/screens/ChatScreen.js) | [DIRECT_MESSAGES.md](DIRECT_MESSAGES.md), [ATTACHMENTS.md](ATTACHMENTS.md) |
| Friends | [FriendsScreen](../src/screens/FriendsScreen.js) | [FRIENDS.md](FRIENDS.md) |
| Alerts (mentions, invites, kicks/bans) | [NotificationsScreen](../src/screens/NotificationsScreen.js) | — |
| Call | [CallScreen](../src/screens/CallScreen.js) | [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) |
| Settings (account, theme, language, notifications) | [SettingsScreen](../src/screens/SettingsScreen.js) | [AUTHENTIFICATION.md](AUTHENTIFICATION.md#account-changes-email--password--delete) |

`ChatScreen` is deliberately **one** screen for both server channels and DMs — it
switches on a `mode` route param (`"dm"` vs channel) and shares the entire
message/reaction/typing/attachment code path between them. See
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md).

## Voice & Calls

Server voice channels ([VoiceContext](../src/voice/VoiceContext.js)) and DM calls
([CallContext](../src/voice/CallContext.js)) are both WebRTC mesh, signaled over
the shared SignalR hub — but React Native has no native `RTCPeerConnection`, so
the actual WebRTC runs inside a **hidden `WebView`** (the "engine") that the
contexts drive via `postMessage`. DM calls add a ring/accept step in front of the
mesh join. See [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md).

## Attachments, Images & GIFs

Camera/library photos and Giphy GIFs both become the same base64 `data:` URL
`AttachmentInput` and ride the single staged-send pipeline in `ChatScreen`.
There's no HEIC handling (the OS image picker hands back JPEG/PNG). See
[ATTACHMENTS.md](ATTACHMENTS.md).

## Testing

Jest (`jest-expo` preset) unit tests for the pure-logic modules — the API
wrappers and the translation dictionaries. Component/screen rendering is not
unit-tested. See [TESTING.md](TESTING.md).

## Summary – Completion Status

| Area | Status |
|---|---|
| Auth (email/password) | Working, no OAuth/refresh/2FA/reset |
| Servers, channels, invites | Working |
| Text chat (channels + DMs), reactions, replies, edit/delete, typing | Working |
| Direct messages (1:1 + groups) | Working |
| Voice channels & DM calls | Working on iOS; Android needs a hosted engine URL (see VOICE_AND_CALLS.md) |
| Roles & permissions | Working |
| Friends (add by username, accept/decline, remove/block) | Working |
| Attachments (camera/library images, Giphy GIFs) | Working |
| Settings — account, theme, language, notifications | Working & persisted |
| Push notifications (OS-level) | Not implemented — in-app toasts only |
