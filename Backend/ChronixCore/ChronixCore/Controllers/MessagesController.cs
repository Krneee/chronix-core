using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using ChronixCore.Data;
using ChronixCore.Hubs;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/messages")]
[Authorize]
public class MessagesController(MyDbContext db, IHubContext<ChatHub> hub) : ControllerBase
{
    // ── GET /api/messages/channel/{channelId} ─────────────────────────────────
    [HttpGet("channel/{channelId:int}")]
    public async Task<IActionResult> GetChannelMessages(int channelId, [FromQuery] long? before, [FromQuery] int? limit)
    {
        var channel = await db.Channels.FindAsync(channelId);
        if (channel is null) return NotFound();
        if (!await db.IsServerMemberAsync(channel.ServerId, User.GetUserId())) return Forbid();

        var query = db.Messages
            .Where(m => m.ChannelId == channelId);

        if (before.HasValue)
            query = query.Where(m => m.Id < before.Value);

        // Defaults to a small initial page (20) so opening a chat doesn't pull
        // its entire history — callers page further back via `before`.
        var pageSize = Math.Clamp(limit ?? 20, 1, 100);

        var messages = await query
            .OrderByDescending(m => m.CreatedAt)
            .Take(pageSize)
            .Select(m => new MessageDto(
                m.Id, m.ChannelId, m.AuthorId, m.Author.DisplayName,
                m.Content, m.IsEdited, m.IsPinned, m.ReplyToId,
                m.CreatedAt, m.UpdatedAt)
            {
                Attachments = m.Attachments
                    .Select(a => new MessageAttachmentDto(a.Id, a.MessageId, a.FileName, a.FileUrl, a.FileSize, a.MimeType))
                    .ToList()
            })
            .ToListAsync();

        return Ok(messages);
    }

    // ── GET /api/messages/{id} ────────────────────────────────────────────────
    [HttpGet("{id:long}")]
    public async Task<IActionResult> GetMessage(long id)
    {
        var msg = await db.Messages
            .Include(m => m.Author)
            .Include(m => m.Attachments)
            .FirstOrDefaultAsync(m => m.Id == id);
        if (msg is null) return NotFound();

        var channel = await db.Channels.FindAsync(msg.ChannelId);
        if (channel is null) return NotFound();
        if (!await db.IsServerMemberAsync(channel.ServerId, User.GetUserId())) return Forbid();

        return Ok(new MessageDto(
            msg.Id, msg.ChannelId, msg.AuthorId, msg.Author.DisplayName,
            msg.Content, msg.IsEdited, msg.IsPinned, msg.ReplyToId,
            msg.CreatedAt, msg.UpdatedAt)
        {
            Attachments = ToAttachmentDtos(msg.Attachments)
        });
    }

    // ── POST /api/messages ────────────────────────────────────────────────────

    [HttpPost]
    public async Task<IActionResult> SendMessage(SendMessageRequest req)
    {
        var userId = User.GetUserId();

        var channel = await db.Channels.FindAsync(req.ChannelId);
        if (channel is null) return NotFound();
        if (!await db.IsServerMemberAsync(channel.ServerId, userId)) return Forbid();
        if (!await db.HasPermissionAsync(channel.ServerId, userId, Permissions.SendMessages)) return Forbid();

        var error = ValidateAttachments(req.Content, req.Attachments);
        if (error is not null) return BadRequest(error);

        var now = DateTime.UtcNow;

        var message = new Message
        {
            ChannelId = req.ChannelId,
            AuthorId  = userId,
            Content   = req.Content ?? "",
            ReplyToId = req.ReplyToId,
            CreatedAt = now,
            UpdatedAt = now
        };

        db.Messages.Add(message);
        await db.SaveChangesAsync();

        if (req.Attachments is { Count: > 0 })
        {
            foreach (var a in req.Attachments)
                db.MessageAttachments.Add(new MessageAttachment
                {
                    MessageId = message.Id, FileName = a.FileName, FileUrl = AttachmentStorage.Save(Request, a.DataUrl, a.FileName),
                    FileSize = a.FileSize, MimeType = a.MimeType
                });
            await db.SaveChangesAsync();
        }

        await db.Entry(message).Reference(m => m.Author).LoadAsync();
        await db.Entry(message).Collection(m => m.Attachments).LoadAsync();

        var dto = new MessageDto(
            message.Id, message.ChannelId, message.AuthorId, message.Author.DisplayName,
            message.Content, message.IsEdited, message.IsPinned, message.ReplyToId,
            message.CreatedAt, message.UpdatedAt)
        {
            Attachments = ToAttachmentDtos(message.Attachments)
        };

        await hub.Clients.Group(req.ChannelId.ToString())
                 .SendAsync("ReceiveMessage", dto);

        // Also push a per-user notification to every other server member, so they
        // get a toast even when they haven't joined this channel's SignalR group
        // (i.e. they're viewing a different channel/server). The client decides
        // whether to actually show it based on what's currently open.
        var serverId = await db.Channels
            .Where(c => c.Id == req.ChannelId)
            .Select(c => c.ServerId)
            .FirstOrDefaultAsync();
        var members = await db.ServerMembers
            .Where(m => m.ServerId == serverId && m.UserId != userId)
            .Select(m => new { m.UserId, m.User.Username })
            .ToListAsync();
        if (members.Count > 0)
        {
            // Work out which members were @mentioned by username so the client can
            // surface a distinct "mentioned you" toast.
            var mentioned = ExtractMentions(message.Content);
            var mentionedUserIds = members
                .Where(m => mentioned.Contains(m.Username))
                .Select(m => m.UserId)
                .ToList();

            await hub.Clients.Users(members.Select(m => m.UserId.ToString()))
                .SendAsync("ReceiveNotification", new
                {
                    kind = "channel",
                    channelId = message.ChannelId,
                    authorId = message.AuthorId,
                    authorName = message.Author.DisplayName,
                    content = message.Content,
                    createdAt = message.CreatedAt,
                    mentionedUserIds
                });
        }

        return CreatedAtAction(nameof(GetMessage), new { id = message.Id }, dto);
    }

    // Matches "@username" tokens (usernames are space-free: letters, digits, . _ -).
    private static readonly Regex MentionRegex =
        new(@"@([A-Za-z0-9_.\-]+)", RegexOptions.Compiled);

    // Returns the set of usernames mentioned in a message body (case-insensitive).
    private static HashSet<string> ExtractMentions(string content) =>
        MentionRegex.Matches(content ?? "")
            .Select(m => m.Groups[1].Value)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

    // ── PUT /api/messages/{id} ────────────────────────────────────────────────

    [HttpPut("{id:long}")]
    public async Task<IActionResult> EditMessage(long id, EditMessageRequest req)
    {
        var userId  = User.GetUserId();
        var message = await db.Messages.FindAsync(id);

        if (message is null)            return NotFound();
        if (message.AuthorId != userId) return Forbid();

        message.Content   = req.Content;
        message.IsEdited  = true;
        message.UpdatedAt = DateTime.UtcNow;

        await db.SaveChangesAsync();
        await db.Entry(message).Reference(m => m.Author).LoadAsync();
        await db.Entry(message).Collection(m => m.Attachments).LoadAsync();

        var dto = new MessageDto(
            message.Id, message.ChannelId, message.AuthorId, message.Author.DisplayName,
            message.Content, message.IsEdited, message.IsPinned, message.ReplyToId,
            message.CreatedAt, message.UpdatedAt)
        {
            Attachments = ToAttachmentDtos(message.Attachments)
        };

        await hub.Clients.Group(message.ChannelId.ToString())
                 .SendAsync("MessageEdited", dto);

        return Ok(dto);
    }

    // ── DELETE /api/messages/{id} ─────────────────────────────────────────────
    [HttpDelete("{id:long}")]
    public async Task<IActionResult> DeleteMessage(long id)
    {
        var userId  = User.GetUserId();
        var message = await db.Messages.FindAsync(id);

        if (message is null) return NotFound();

        if (message.AuthorId != userId)
        {
            var channelForPermCheck = await db.Channels.FindAsync(message.ChannelId);
            if (channelForPermCheck is null) return NotFound();
            if (!await db.HasPermissionAsync(channelForPermCheck.ServerId, userId, Permissions.DeleteMessages))
                return Forbid();
        }

        var channelId = message.ChannelId;

        db.Messages.Remove(message);
        await db.SaveChangesAsync();

        await hub.Clients.Group(channelId.ToString())
                 .SendAsync("MessageDeleted", new { id, channelId });

        return NoContent();
    }

    // ── DELETE /api/messages/channel/{channelId} ──────────────────────────────
    // Wipes the entire message history for a channel — every message and its
    // attachments/reactions, for every member. Unlike single-message delete,
    // authorship doesn't matter here: this always requires DeleteMessages
    // since it's destructive for the whole channel, not just the caller's own
    // messages. Also the practical fix for a channel whose history has grown
    // heavy with old base64-inlined image attachments (see AttachmentStorage) —
    // clearing it is the only way to shrink an already-bloated history since
    // that migration isn't retroactive.
    [HttpDelete("channel/{channelId:int}")]
    public async Task<IActionResult> ClearChannelMessages(int channelId)
    {
        var channel = await db.Channels.FindAsync(channelId);
        if (channel is null) return NotFound();

        var userId = User.GetUserId();
        if (!await db.HasPermissionAsync(channel.ServerId, userId, Permissions.DeleteMessages))
            return Forbid();

        // ExecuteDeleteAsync issues a direct SQL DELETE instead of loading
        // every row (and its potentially-huge attachment payloads) into
        // memory first — attachments/reactions cascade at the DB level the
        // same way they already do for the single-message delete above.
        await db.Messages.Where(m => m.ChannelId == channelId).ExecuteDeleteAsync();

        await hub.Clients.Group(channelId.ToString())
                 .SendAsync("ChannelCleared", new { channelId });

        return NoContent();
    }

    // ── Reactions ─────────────────────────────────────────────────────────────
    public record ReactRequest([Required, MinLength(1), MaxLength(32)] string Emoji);

    // Reactions for a channel's messages, so the client can render them on load.
    // Scoped to `messageIds` (the page the client currently has loaded) when
    // given — without it this would scan every reaction ever left in the
    // channel's whole history on every poll tick, which is what made chats
    // with a lot of history slow to open.
    [HttpGet("channel/{channelId:int}/reactions")]
    public async Task<IActionResult> GetChannelReactions(int channelId, [FromQuery] string? messageIds)
    {
        var channel = await db.Channels.FindAsync(channelId);
        if (channel is null) return NotFound();
        if (!await db.IsServerMemberAsync(channel.ServerId, User.GetUserId())) return Forbid();

        var query = db.MessageReactions.Where(r => r.Message.ChannelId == channelId);

        var ids = ParseIds(messageIds);
        if (ids is not null)
            query = query.Where(r => ids.Contains(r.MessageId));

        var reactions = await query
            .Select(r => new MessageReactionDto(
                r.Id, r.MessageId, r.UserId, r.User.DisplayName, r.Emoji, r.CreatedAt))
            .ToListAsync();
        return Ok(reactions);
    }

    // Parses a comma-separated list of message ids from a query string, or
    // null if none was given (callers then fall back to the unscoped query).
    private static List<long>? ParseIds(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        return raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(long.Parse)
            .ToList();
    }

    // Add the current user's reaction (idempotent: re-adding the same emoji is a no-op).
    [HttpPost("{id:long}/reactions")]
    public async Task<IActionResult> AddReaction(long id, ReactRequest req)
    {
        var userId  = User.GetUserId();
        var message = await db.Messages.FindAsync(id);
        if (message is null) return NotFound();

        var channel = await db.Channels.FindAsync(message.ChannelId);
        if (channel is null) return NotFound();
        if (!await db.IsServerMemberAsync(channel.ServerId, userId)) return Forbid();

        var reaction = await db.MessageReactions
            .FirstOrDefaultAsync(r => r.MessageId == id && r.UserId == userId && r.Emoji == req.Emoji);
        if (reaction is null)
        {
            reaction = new MessageReaction { MessageId = id, UserId = userId, Emoji = req.Emoji, CreatedAt = DateTime.UtcNow };
            db.MessageReactions.Add(reaction);
            await db.SaveChangesAsync();
        }

        await db.Entry(reaction).Reference(r => r.User).LoadAsync();
        var dto = new MessageReactionDto(
            reaction.Id, reaction.MessageId, reaction.UserId, reaction.User.DisplayName, reaction.Emoji, reaction.CreatedAt);

        await hub.Clients.Group(message.ChannelId.ToString())
                 .SendAsync("ReactionAdded", new { channelId = message.ChannelId, reaction = dto });

        return Ok(dto);
    }

    // Remove the current user's reaction with the given emoji (emoji as a query
    // param so multi-byte emoji don't have to live in the URL path).
    [HttpDelete("{id:long}/reactions")]
    public async Task<IActionResult> RemoveReaction(long id, [FromQuery] string emoji)
    {
        var userId  = User.GetUserId();
        var message = await db.Messages.FindAsync(id);
        if (message is null) return NotFound();

        var channel = await db.Channels.FindAsync(message.ChannelId);
        if (channel is null) return NotFound();
        if (!await db.IsServerMemberAsync(channel.ServerId, userId)) return Forbid();

        var reaction = await db.MessageReactions
            .FirstOrDefaultAsync(r => r.MessageId == id && r.UserId == userId && r.Emoji == emoji);
        if (reaction is null) return NoContent();

        db.MessageReactions.Remove(reaction);
        await db.SaveChangesAsync();

        await hub.Clients.Group(message.ChannelId.ToString())
                 .SendAsync("ReactionRemoved", new { channelId = message.ChannelId, messageId = id, userId, emoji });

        return NoContent();
    }

    public record SendMessageRequest(
        [Required]                int     ChannelId,
        [MaxLength(4000)]         string? Content,
        long?  ReplyToId,
        List<AttachmentInput>? Attachments
    );

    public record AttachmentInput(string FileName, string MimeType, int FileSize, string DataUrl);

    public record EditMessageRequest(
        [Required, MinLength(1), MaxLength(4000)] string Content
    );

    // Max size for a single uploaded attachment (data URL), in bytes.
    public const int MaxAttachmentBytes = 10 * 1024 * 1024;

    public static List<MessageAttachmentDto> ToAttachmentDtos(IEnumerable<MessageAttachment> atts) =>
        atts.Select(a => new MessageAttachmentDto(a.Id, a.MessageId, a.FileName, a.FileUrl, a.FileSize, a.MimeType)).ToList();

    // Returns an error string if the message has neither text nor a (valid-sized)
    // attachment, otherwise null.
    public static string? ValidateAttachments(string? content, List<AttachmentInput>? attachments)
    {
        var hasText = !string.IsNullOrWhiteSpace(content);
        var hasFiles = attachments is { Count: > 0 };
        if (!hasText && !hasFiles) return "Message must have text or an attachment.";
        if (attachments is not null)
            foreach (var a in attachments)
                if (a.FileSize > MaxAttachmentBytes || (a.DataUrl?.Length ?? 0) > MaxAttachmentBytes * 2)
                    return $"\"{a.FileName}\" is too large (max {MaxAttachmentBytes / (1024 * 1024)} MB).";
        return null;
    }
}