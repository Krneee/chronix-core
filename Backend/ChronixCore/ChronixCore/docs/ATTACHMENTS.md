# Attachments (Backend)

Documents how image attachments are stored and served. Files:
[Services/AttachmentStorage.cs](../Services/AttachmentStorage.cs), the send paths
in [MessagesController.cs](../Controllers/MessagesController.cs) and
[DirectMessagesController.cs](../Controllers/DirectMessagesController.cs),
static-file serving set up in [Program.cs](../Program.cs).

## The shape

A client sends attachments inline as part of a message, using
`AttachmentInput(FileName, MimeType, FileSize, DataUrl)` where `DataUrl` is a
`data:<mime>;base64,<...>` string. Both controllers share this type and the
static validation in [MessagesController](../Controllers/MessagesController.cs):

- a message must have **text or at least one attachment** (`ValidateAttachments`);
- each attachment is capped at **10 MB** (`MaxAttachmentBytes`), checked against
  both `FileSize` and the base64 payload length.

## base64 → disk (why `AttachmentStorage` exists)

Attachments used to be stored as the raw base64 data URL directly in the
`FileUrl` column. That meant every message-history fetch shipped the full image
bytes for every attachment on the page — several extra megabytes on *every* chat
open, which is exactly why chats with photos loaded noticeably slower than
text-only ones.

[AttachmentStorage.Save](../Services/AttachmentStorage.cs) fixes this at write
time: it decodes the data URL once, writes the bytes to `wwwroot/uploads/{guid}.ext`,
and stores a small absolute URL in `FileUrl` instead. Message history is now
lightweight JSON; the image is fetched separately by the client, once, only when
it actually renders.

```mermaid
flowchart LR
    A["POST message { attachments: [{ dataUrl: 'data:image/png;base64,...' }] }"] --> B["ValidateAttachments (≤10MB, has content)"]
    B --> C["insert Message / DirectMessage"]
    C --> D["AttachmentStorage.Save per attachment"]
    D --> E["decode base64 → wwwroot/uploads/{guid}.ext"]
    E --> F["FileUrl = https://host/uploads/{guid}.ext"]
    F --> G["MessageAttachment row stores the small URL"]
    G --> H["ReceiveMessage push + 201 carry attachment DTOs (URLs only)"]
```

`Save` falls back to returning the input string unchanged if it isn't a data URL
(already-migrated rows, or a plain `https://` URL like a hosted image), so mixed
old/new data keeps working.

## Serving the files

[Program.cs](../Program.cs) calls `app.UseStaticFiles()` and pre-creates
`wwwroot/uploads` at startup (otherwise it's created lazily on the first upload).
The uploads path has **no auth** — attachment URLs act as unguessable bearer
links (a random GUID filename), the same trust model as most chat apps' CDN
links.

## Not retroactive → "clear history"

The base64→disk change only applies to **new** attachments; rows written before
it still carry base64 in `FileUrl`. There's no migration that rewrites them, so
the only way to shrink an already-bloated chat is to wipe its history
(`DELETE /api/messages/channel/{id}` or `DELETE /api/dm/conversations/{id}/messages`,
via `ExecuteDeleteAsync`). See
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md#clearing-history-attachment-bloat).

## Notes / gaps

- **Images only in practice** — the pipeline stores whatever bytes it's given,
  but the clients only send images/GIFs; there's no MIME allow-list or virus
  scanning server-side beyond the size cap.
- **Local disk storage** — files live on the app's own `wwwroot/uploads`, not an
  external object store/CDN, so they're tied to that host's filesystem.
- **No cleanup on delete** — deleting a message removes the DB row but the file
  on disk under `wwwroot/uploads` isn't garbage-collected.
