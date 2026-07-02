using System.Text.RegularExpressions;

namespace ChronixCore.Services;

// Message/DM attachments used to be stored as a raw base64 data URL directly
// in the FileUrl column. That meant every message history fetch (GET
// /messages, GET /dm/.../messages) shipped the full image bytes for every
// attachment in the page — for DM conversations with photos, that's several
// extra megabytes on *every* chat open, which is why DMs with images loaded
// noticeably slower than text-only channels.
//
// This writes the decoded bytes to disk under wwwroot/uploads once, and
// FileUrl becomes a small link to that file instead. Message history is now
// lightweight JSON; the image itself is fetched separately by the client,
// once, only when it actually needs to render it.
public static class AttachmentStorage
{
    private static readonly Regex DataUrlPattern = new(@"^data:(?<mime>[\w\-\+/]+);base64,(?<data>.+)$", RegexOptions.Compiled);

    // Saves a "data:<mime>;base64,<...>" string to wwwroot/uploads and returns
    // an absolute URL to it. Falls back to returning the input unchanged if it
    // isn't a data URL (e.g. already-migrated rows, or unexpected input) —
    // callers should already have validated size via ValidateAttachments.
    public static string Save(HttpRequest request, string dataUrl, string fileName)
    {
        var match = DataUrlPattern.Match(dataUrl ?? "");
        if (!match.Success) return dataUrl ?? "";

        var bytes = Convert.FromBase64String(match.Groups["data"].Value);
        var ext = Path.GetExtension(fileName);
        if (string.IsNullOrEmpty(ext)) ext = "." + match.Groups["mime"].Value.Split('/').Last();

        var uploadsDir = Path.Combine(AppContext.BaseDirectory, "wwwroot", "uploads");
        Directory.CreateDirectory(uploadsDir);

        var storedName = $"{Guid.NewGuid()}{ext}";
        File.WriteAllBytes(Path.Combine(uploadsDir, storedName), bytes);

        return $"{request.Scheme}://{request.Host}/uploads/{storedName}";
    }
}
