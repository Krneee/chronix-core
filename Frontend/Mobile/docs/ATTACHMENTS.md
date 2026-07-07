# Attachments, Images & GIFs (Mobile)

Documents how a photo (camera or library) or a Giphy GIF gets from "picked" to
"sent message". Files: [pickImage.js](../src/utils/pickImage.js) (camera/library
+ save-to-gallery), [giphy.js](../src/api/giphy.js) (Giphy client +
`gifToAttachment`), [GifPickerModal.js](../src/components/GifPickerModal.js) (the
picker UI), consumed by [ChatScreen.js](../src/screens/ChatScreen.js) (staging +
send) and by [ServersScreen](../src/screens/ServersScreen.js) /
[SettingsScreen](../src/screens/SettingsScreen.js) (avatar/server icons).

## One shape, one pipeline

Every attachment — a camera shot, a library photo, or a GIF — is normalised to
the backend's `AttachmentInput`:

```js
{ fileName, mimeType, fileSize, dataUrl }   // dataUrl = "data:<mime>;base64,<...>"
```

The image bytes are **base64-inlined** into `dataUrl` and the backend stores that
string verbatim as the attachment's `FileUrl`. There's no upload endpoint and no
CDN — the same reason the backend can't fetch a Giphy URL itself (see
[GIFs](#gifs) below). Because inlined base64 is heavy, both channels and DMs have
a "clear history" action that frees these attachments (see
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md#messages-send-reply-edit-delete-reactions)).

> No HEIC handling (unlike the Windows app): Expo's image picker returns
> JPEG/PNG bytes already decoded from the OS, so there's nothing to convert
> client-side.

## Staging: nothing sends immediately

Picking a photo or a GIF doesn't send anything — it lands in `pendingImage`
state, shown as a removable preview above the input bar, and is only sent
(bundled with whatever text was typed) when the user hits send. Only **one**
pending image at a time on mobile.

```mermaid
flowchart LR
    A["📎 → Take photo / Choose from library"] --> B["captureImageAttachment(source)"]
    C["GIF button → GifPickerModal"] --> D["gifToAttachment(gif)"]
    B --> E["setPendingImage(att) → preview above input"]
    D --> E
    E --> F{hit send}
    F -- yes --> G["send(content, [pendingImage], replyToId) → clear pending"]
    E -- "✕ on preview" --> H[clear pending, keep typing]
```

## Camera / library

[pickImage.js](../src/utils/pickImage.js) has two entry points over
`expo-image-picker`, differing only in cropping:

- **`captureImageAsDataUrl`** — forces a square 1:1 crop, returns a bare
  `dataUrl` string. Used for **avatars and server icons**.
- **`captureImageAttachment`** — no forced crop, returns the full
  `AttachmentInput`. Used for **chat images**.

Both request the camera or media-library permission first (returning `{ error }`
on denial), ask the picker for `base64: true`, and fall back to
`image/jpeg` + a base64-derived `fileSize` when the picker doesn't report them
(keeping the backend's size check honest). `downloadDataUrlImage` does the
reverse — parses a `data:` URL and saves it to the device gallery via
`expo-media-library` (the "save image" action in the chat lightbox and Settings).

## GIFs

[giphy.js](../src/api/giphy.js) is a small Giphy client (public API key, `pg-13`
rating). [GifPickerModal](../src/components/GifPickerModal.js) shows **trending**
on open and **search-as-you-type** with a 400ms debounce (`SEARCH_DEBOUNCE_MS`)
to avoid a request per keystroke against Giphy's rate-limited API.

A picked GIF can't be sent as a URL — the backend can't fetch Giphy — so
`gifToAttachment` downloads the GIF's bytes and inlines them, reusing the exact
same attachment path as a camera/library image:

```mermaid
sequenceDiagram
    participant User
    participant UI as GifPickerModal
    participant Giphy as api.giphy.com
    participant FS as expo-file-system

    User->>UI: open picker
    UI->>Giphy: GET /trending (pg-13)
    User->>UI: type a query (400ms debounce)
    UI->>Giphy: GET /search?q=...
    User->>UI: tap a GIF
    UI->>FS: downloadAsync(downsized_medium.url → cache)
    FS->>UI: readAsStringAsync(base64)
    UI->>UI: gifToAttachment → { mimeType:"image/gif", dataUrl:"data:image/gif;base64,...", fileSize }
    UI->>UI: setPendingImage(att)  %% now identical to a photo attachment
```

`downsized_medium` is chosen deliberately — it stays under the backend's 10MB cap
while still being the real animated GIF (the tiny grid-preview rendition would be
too low-res to send). `fileSize` falls back to the decoded base64 byte length
since the download doesn't report it. This whole path is covered by
[giphy.test.js](../src/api/giphy.test.js) — see [TESTING.md](TESTING.md).

## Rendering

`ChatScreen` renders an attachment whose `mimeType` starts with `image/` as an
inline image; tapping it opens a full-screen lightbox with a save-to-gallery
action (`downloadDataUrlImage`). GIFs animate inline like any other image since
they're just `image/gif` data URLs — the renderer has no idea a GIF came from
Giphy rather than the camera roll.
