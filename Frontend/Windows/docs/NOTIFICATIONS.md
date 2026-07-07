# Toast Notifications (Frontend)

Documents the top-center "toast" that pops up for incoming messages and
social events. File: [notifications.js](../app/js/notifications.js)
(`window.chronixNotify`), called from
[renderer.js](../app/js/renderer.js)'s `maybeNotify()` and the equivalent
code in [directmessages.js](../app/js/directmessages.js). See also
[INBOX.md](INBOX.md) — most of the same events add a toast *and* an inbox
item, side by side.

## The preferences it reads

Settings → Notifications (wired in `settings.js`) writes three booleans to
`localStorage["chronix_notification_prefs"]`: `desktop`, `sound`,
`mentionsOnly`. `notifications.js` reads this key **fresh on every call**
(never cached), so a change made in Settings takes effect immediately for
the next incoming event — no reload needed. This is one of the few Settings
sub-panels that's actually wired end-to-end (see the corrected note in
[OVERVIEW.md](OVERVIEW.md#settings-page-htmlsettingssettingshtml--settingsjs)):
Appearance, Notifications, and Language are all persisted and functional;
only Privacy is still a no-op.

```mermaid
flowchart TD
    A["notify(opts)"] --> B{"prefs.desktop?"}
    B -- false --> Z["return null — no toast, no sound"]
    B -- true --> C[render + show the toast]
    C --> D{"prefs.sound?"}
    D -- true --> E["playSound() — throttled to once/250ms"]
    D -- false --> F[skip]
```

Turning **desktop notifications** off suppresses the sound too, since
`playSound()` only ever runs from inside `notify()` itself — there's no
"silent but still play a sound" combination.

## Deciding whether to notify at all (`maybeNotify`, in renderer.js/directmessages.js)

`notifications.js` itself has no idea what a "channel" or "mention" is — all
of that filtering happens one layer up, in the page that calls it:

```mermaid
flowchart TD
    A["Incoming ReceiveNotification n"] --> B{"n.authorId === me.id?"}
    B -- yes --> Z[skip — never notify about your own message]
    B -- no --> C{"kind is server_removed /\nserver_owner_transferred?"}
    C -- yes --> D["simple toast: server name + kicked/banned/now-owner text\n(no avatar lookup, no mention logic applies)"]
    C -- no --> E["mentionsMe = me.id in n.mentionedUserIds"]
    E --> F{"kind==channel AND that channel is\nactively focused AND not mentioned?"}
    F -- yes --> Z2[skip — already looking at it]
    F -- no --> G{"prefs.mentionsOnly AND kind==channel AND not mentioned?"}
    G -- yes --> Z3[skip]
    G -- no --> H["getAvatarUrl(authorId) then notify({\n  title: mentioned ? 'X mentioned you' : authorName,\n  text: content, avatarUrl, onClick → jump to that DM/channel })"]
```

`mentionsOnly` deliberately only applies to `kind: "channel"` — DMs and
direct social events (friend requests, server invites, kicks, ownership
transfers) are already addressed to you specifically, so muting "non-mention
channel chatter" while still surfacing those makes sense; muting DMs too
would defeat the point of the DM existing.

## Rendering, stacking, and dismissal

- Toasts stack top-to-bottom, capped at `MAX_TOASTS = 4`. Once full, the
  **oldest is removed immediately** (`el.remove()`, no animation) rather
  than through the normal fade-out — a toast mid-fade-out still counts as a
  DOM child until its own removal timer fires, so reusing the animated path
  here could spin without ever making room.
- Each toast auto-dismisses after `VISIBLE_MS = 5000` ms, or immediately on
  click (its own click handler always calls `dismiss()` in a `finally`, even
  if `onClick` throws) or on clicking its `×`.
- `dismiss()` guards against double-firing via a `dataset.dismissed` flag,
  since both the timeout and a user click can race to dismiss the same
  toast.

## The notification sound

Resolved once, relative to `notifications.js`'s own
`document.currentScript.src`, to `Frontend/Tunes/notification_sound.m4a` —
this makes the path correct regardless of which page (`index.html` vs
`html/directmessages/directmessages.html`, at different folder depths)
loaded the script. Playback is throttled to at most once every 250ms so a
burst of messages doesn't machine-gun the sound, and any `play()` rejection
(e.g. autoplay policy) is swallowed rather than surfaced.

## Known gaps

- No OS-level/native notification (Electron's `Notification` API) — this is
  an in-window toast only, so it's invisible if the app is minimized or
  behind another window.
- No notification history beyond what's still visible in the inbox (see
  [INBOX.md](INBOX.md)) — a dismissed or auto-expired toast is gone.
