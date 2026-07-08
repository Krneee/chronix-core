# Attachments, Images & GIFs (Frontend)

Documents how files, pasted images, HEIC photos, and Giphy GIFs get from
"picked" to "sent message" in both the server view and DM view. File:
[compose.js](../app/js/compose.js) (shared module,
`window.ChronixCompose`) + [gif.js](../app/js/gif.js)
(`window.ChronixGif`). Both are loaded on `index.html` and
`directmessages.html` and wired identically in `renderer.js` /
`directmessages.js`.

## Staging: nothing sends immediately

Picking, dropping, or GIF-picking an attachment never sends a message by
itself; it lands in a **staging area** above the input
(`createAttachmentStaging`), shown as a removable chip, and is only actually
sent (bundled with whatever text was typed) when the user hits send. This
was a deliberate change from the earlier behavior where attaching a file
fired off a message right away.

```mermaid
flowchart LR
    A["Pick file (+) / drop file / pick GIF"] --> B["processAttachedFile()\nor gifToAttachment()"]
    B --> C["attachmentStaging.add(att)\n→ chip rendered above the input"]
    C --> D{User hits send}
    D -- yes --> E["sendMessage() reads attachmentStaging.list(),\nPOSTs {content, attachments}, then .clear()"]
    C -- "x on a chip" --> F[remove just that one before sending]
```

`att` is always the same shape regardless of source:
`{ fileName, mimeType, fileSize, dataUrl }`. The backend just stores
`dataUrl` verbatim as the attachment's `FileUrl`. It doesn't care whether
that string is a base64 `data:` URL or a plain `https://` URL (see
[GIFs](#gifs-no-file-at-all) below for why that matters).

## Picking a file / drag-and-drop

```mermaid
flowchart TD
    A["'+' button click → hidden file input"] --> C[processAttachedFile]
    B["Drop onto .chat-area\n(dragover/drop hijacked so Electron doesn't\nnavigate the window to file://path instead)"] --> C
    C --> D{Over 10 MB?}
    D -- yes --> E[alert, abort]
    D -- no --> F{"HEIC/HEIF? (.heic/.heif or image/heic mimetype)"}
    F -- yes --> G["heic2any: decode + re-encode as JPEG\n(bundled WASM/libheif, fully offline)"]
    F -- no --> H[FileReader.readAsDataURL]
    G --> H
    H --> I[attachmentStaging.add]
```

`window.heic2any` exists because Chromium has **no built-in HEIC decoder**.
iPhones default to HEIC for photos, so without this step a photo sent from
an iPhone would silently fail to render for the recipient (it would just
show as a generic file chip, or as visual noise if a decoder attempted to
decode the wrong format). The MIME type also gets guessed from the file
extension as a fallback (`guessImageMimeType`) since Windows' native file
dialog sometimes leaves `File.type` empty for some images.

## Rendering: image vs. generic file

`renderAttachments(container, attachments)` decides per-attachment whether to
render an inline `<img>` or a "<img src="../../../docs/icons/paperclip.svg" width="12" height="12" alt="paperclip icon" /> filename (size)" download chip, based on
`mimeType`, falling back to the file extension if the mimetype is missing
or wrong (covers attachments sent before the HEIC/extension-fallback fixes
existed). Clicking an image opens a self-contained in-app lightbox
(`openLightbox`, its own injected `<style>` tag, ESC/backdrop-click to
close) instead of `window.open()`, since Electron blocks unhandled
`window.open()` calls by default.

Right-click → "Save image as..." is **not** a browser default in Electron;
it shows nothing at all unless the app builds a context menu itself.
[main.js](../app/main.js) listens for `webContents.on("context-menu")` and,
only when `params.mediaType === "image"`, offers a native save dialog via
`webContents.downloadURL(params.srcURL)`.

## GIFs: no file at all

[gif.js](../app/js/gif.js) is a self-contained Giphy client (own trending
cache, debounced search, its own injected panel styles) that never touches
`processAttachedFile`. A picked GIF is turned straight into an attachment
object whose `dataUrl` is Giphy's own CDN URL (`images.fixed_height.url`),
not a locally-encoded data URL:

```mermaid
sequenceDiagram
    participant User
    participant UI as gif.js
    participant Giphy as api.giphy.com

    User->>UI: Click GIF button
    UI->>Giphy: GET /v1/gifs/trending?api_key=...&limit=24 (cached after first fetch)
    Giphy-->>UI: [gif...]
    User->>UI: type a search (600ms debounce, min 2 chars)
    UI->>Giphy: GET /v1/gifs/search?q=...
    Giphy-->>UI: [gif...]
    User->>UI: click a tile
    UI->>UI: gifToAttachment(gif) → { fileName, mimeType: "image/gif", fileSize, dataUrl: gif.images.fixed_height.url }
    UI->>UI: onPick(att) → attachmentStaging.add(att)
```

The debounce and trending cache exist because the free/beta Giphy API key
has a low hourly rate limit; search-as-you-type would exhaust it almost
immediately without them. Reusing the attachment pipeline for GIFs (instead
of a separate "GIF message" type) means the whole staging/preview/lightbox
system works for them with zero extra code. The backend has no idea a GIF
was sent via Giphy rather than uploaded.
