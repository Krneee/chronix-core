using System.ComponentModel.DataAnnotations;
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
[Route("api/dm")]
[Authorize]
public class DirectMessagesController(MyDbContext db, IHubContext<ChatHub> hub) : ControllerBase
{
    // Clients receive live DM events on the SignalR group "dm-{conversationId}".
    private static string Group(int conversationId) => $"dm-{conversationId}";

    private Task<bool> IsMemberAsync(int conversationId, int userId) =>
        db.DirectConversationMembers.AnyAsync(m => m.ConversationId == conversationId && m.UserId == userId);

    // ── GET /api/dm/conversations ─────────────────────────────────────────────
    // All conversations the caller takes part in.
    [HttpGet("conversations")]
    public async Task<IActionResult> GetConversations()
    {
        var conversations = await db.GetConversationsByUserAsync(User.GetUserId());
        return Ok(conversations);
    }

    // ── POST /api/dm/conversations ────────────────────────────────────────────
    // Opens a 1:1 DM (returns the existing one if it already exists) or creates a group.
    public record CreateConversationRequest(int? RecipientUserId, bool IsGroup, string? GroupName, string? IconUrl, List<int>? MemberIds);

    [HttpPost("conversations")]
    public async Task<IActionResult> CreateConversation(CreateConversationRequest req)
    {
        var userId = User.GetUserId();
        var now = DateTime.UtcNow;

        if (!req.IsGroup)
        {
            if (req.RecipientUserId is not int otherId)
                return BadRequest("RecipientUserId is required for a direct conversation.");
            if (otherId == userId)
                return BadRequest("You cannot start a conversation with yourself.");
            if (!await db.Users.AnyAsync(u => u.Id == otherId))
                return NotFound("Recipient not found.");

            // Reuse an existing 1:1 conversation between exactly these two users
            var existing = await db.DirectConversations
                .Where(c => !c.IsGroup
                            && c.Members.Count == 2
                            && c.Members.Any(m => m.UserId == userId)
                            && c.Members.Any(m => m.UserId == otherId))
                .Select(c => new DirectConversationDto(c.Id, c.IsGroup, c.GroupName, c.IconUrl, c.CreatedAt,
                    c.Members.Select(m => new UserDto(m.User.Id, m.User.Username, m.User.DisplayName, m.User.AvatarUrl, m.User.Status)).ToList()))
                .FirstOrDefaultAsync();
            if (existing is not null) return Ok(existing);

            var convo = new DirectConversation
            {
                IsGroup = false,
                CreatedAt = now,
                Members =
                {
                    new DirectConversationMember { UserId = userId,  JoinedAt = now },
                    new DirectConversationMember { UserId = otherId, JoinedAt = now }
                }
            };
            db.DirectConversations.Add(convo);
            await db.SaveChangesAsync();

            var convoMembers = await db.Users
                .Where(u => u.Id == userId || u.Id == otherId)
                .Select(u => new UserDto(u.Id, u.Username, u.DisplayName, u.AvatarUrl, u.Status))
                .ToListAsync();

            return CreatedAtAction(nameof(GetConversations), null,
                new DirectConversationDto(convo.Id, convo.IsGroup, convo.GroupName, convo.IconUrl, convo.CreatedAt, convoMembers));
        }

        // Group conversation: creator is always a member
        var memberIds = (req.MemberIds ?? [])
            .Append(userId)
            .Distinct()
            .ToList();

        var known = await db.Users.Where(u => memberIds.Contains(u.Id)).Select(u => u.Id).ToListAsync();
        if (known.Count != memberIds.Count)
            return BadRequest("One or more members do not exist.");

        var group = new DirectConversation
        {
            IsGroup = true,
            GroupName = req.GroupName,
            IconUrl = req.IconUrl,
            CreatedAt = now
        };
        foreach (var id in memberIds)
            group.Members.Add(new DirectConversationMember { UserId = id, JoinedAt = now });

        db.DirectConversations.Add(group);
        await db.SaveChangesAsync();

        var groupMembers = await db.Users
            .Where(u => memberIds.Contains(u.Id))
            .Select(u => new UserDto(u.Id, u.Username, u.DisplayName, u.AvatarUrl, u.Status))
            .ToListAsync();

        return CreatedAtAction(nameof(GetConversations), null,
            new DirectConversationDto(group.Id, group.IsGroup, group.GroupName, group.IconUrl, group.CreatedAt, groupMembers));
    }

    // ── PUT /api/dm/conversations/{conversationId} ────────────────────────────
    // Updates a group's name and/or picture. Any member can do this — group
    // chats have no owner concept (see CreateConversation).
    public record UpdateConversationRequest(string? GroupName, string? IconUrl);

    [HttpPut("conversations/{conversationId:int}")]
    public async Task<IActionResult> UpdateConversation(int conversationId, UpdateConversationRequest req)
    {
        var userId = User.GetUserId();
        var conversation = await db.DirectConversations.FindAsync(conversationId);
        if (conversation is null) return NotFound();
        if (!conversation.IsGroup) return BadRequest("Only group conversations can be updated.");
        if (!await IsMemberAsync(conversationId, userId)) return Forbid();

        if (req.GroupName is not null) conversation.GroupName = req.GroupName;
        if (req.IconUrl is not null) conversation.IconUrl = req.IconUrl;
        await db.SaveChangesAsync();

        var dto = await db.GetConversationsByUserAsync(userId);
        var updated = dto.First(c => c.Id == conversationId);

        await hub.Clients.Group(Group(conversationId)).SendAsync("ConversationUpdated", updated);

        return Ok(updated);
    }

    // ── POST /api/dm/conversations/{conversationId}/members ──────────────────
    // Adds a friend to an existing group conversation. Only group conversations
    // support this — 1:1 conversations are escalated into a new group instead
    // (see CreateConversation) so their fixed two-member shape is never mutated.
    public record AddConversationMemberRequest([Required] int UserId);

    [HttpPost("conversations/{conversationId:int}/members")]
    public async Task<IActionResult> AddMember(int conversationId, AddConversationMemberRequest req)
    {
        var userId = User.GetUserId();
        var conversation = await db.DirectConversations.FindAsync(conversationId);
        if (conversation is null) return NotFound();
        if (!conversation.IsGroup) return BadRequest("Only group conversations can have members added.");
        if (!await IsMemberAsync(conversationId, userId)) return Forbid();

        if (!await db.Users.AnyAsync(u => u.Id == req.UserId))
            return NotFound("User not found.");
        if (await IsMemberAsync(conversationId, req.UserId))
            return Conflict("User is already a member of this conversation.");

        var now = DateTime.UtcNow;
        db.DirectConversationMembers.Add(new DirectConversationMember
        {
            ConversationId = conversationId,
            UserId = req.UserId,
            JoinedAt = now
        });
        await db.SaveChangesAsync();

        var dto = await db.GetConversationsByUserAsync(userId);
        var updated = dto.First(c => c.Id == conversationId);

        // Live-update everyone already in the conversation, and let the newly
        // added member know this conversation now exists for them.
        await hub.Clients.Group(Group(conversationId)).SendAsync("ConversationMemberAdded", updated);
        await hub.Clients.User(req.UserId.ToString()).SendAsync("AddedToConversation", updated);

        return Ok(updated);
    }

    // ── DELETE /api/dm/conversations/{conversationId}/members/{userId} ───────
    // Leaves a group conversation. Only the member themself may remove their own membership.
    [HttpDelete("conversations/{conversationId:int}/members/{userId:int}")]
    public async Task<IActionResult> RemoveMember(int conversationId, int userId)
    {
        var currentUserId = User.GetUserId();
        if (userId != currentUserId) return Forbid();

        var conversation = await db.DirectConversations.FindAsync(conversationId);
        if (conversation is null) return NotFound();
        if (!conversation.IsGroup) return BadRequest("Only group conversations can be left.");

        var member = await db.DirectConversationMembers
            .FirstOrDefaultAsync(m => m.ConversationId == conversationId && m.UserId == userId);
        if (member is null) return NotFound();

        db.DirectConversationMembers.Remove(member);
        await db.SaveChangesAsync();

        await hub.Clients.Group(Group(conversationId)).SendAsync("ConversationMemberRemoved", new { conversationId, userId });

        return NoContent();
    }

    // ── GET /api/dm/conversations/{conversationId}/messages ───────────────────
    // Newest first; pass ?before={messageId} to page backwards.
    [HttpGet("conversations/{conversationId:int}/messages")]
    public async Task<IActionResult> GetMessages(int conversationId, [FromQuery] long? before, [FromQuery] int? limit)
    {
        if (!await IsMemberAsync(conversationId, User.GetUserId())) return Forbid();

        var query = db.DirectMessages.Where(m => m.ConversationId == conversationId);
        if (before.HasValue)
            query = query.Where(m => m.Id < before.Value);

        // Defaults to a small initial page (20) so opening a chat doesn't pull
        // its entire history — callers page further back via `before`.
        var pageSize = Math.Clamp(limit ?? 20, 1, 100);

        var messages = await query
            .OrderByDescending(m => m.CreatedAt)
            .Take(pageSize)
            .Select(m => new DirectMessageDto(
                m.Id, m.ConversationId, m.AuthorId, m.Author.DisplayName,
                m.Content, m.IsEdited, m.ReplyToId, m.CreatedAt, m.UpdatedAt)
            {
                Attachments = m.Attachments
                    .Select(a => new DirectMessageAttachmentDto(a.Id, a.MessageId, a.FileName, a.FileUrl, a.FileSize, a.MimeType))
                    .ToList()
            })
            .ToListAsync();

        return Ok(messages);
    }

    // ── GET /api/dm/messages/{id} ─────────────────────────────────────────────
    [HttpGet("messages/{id:long}")]
    public async Task<IActionResult> GetMessage(long id)
    {
        var message = await db.DirectMessages
            .Where(m => m.Id == id)
            .Select(m => new DirectMessageDto(
                m.Id, m.ConversationId, m.AuthorId, m.Author.DisplayName,
                m.Content, m.IsEdited, m.ReplyToId, m.CreatedAt, m.UpdatedAt)
            {
                Attachments = m.Attachments
                    .Select(a => new DirectMessageAttachmentDto(a.Id, a.MessageId, a.FileName, a.FileUrl, a.FileSize, a.MimeType))
                    .ToList()
            })
            .FirstOrDefaultAsync();

        if (message is null) return NotFound();
        if (!await IsMemberAsync(message.ConversationId, User.GetUserId())) return Forbid();

        return Ok(message);
    }

    // ── POST /api/dm/conversations/{conversationId}/messages ──────────────────
    // Reuses the channel controller's attachment input + validation (same limits).
    public record SendDirectMessageRequest(string? Content, long? ReplyToId, List<MessagesController.AttachmentInput>? Attachments);

    [HttpPost("conversations/{conversationId:int}/messages")]
    public async Task<IActionResult> SendMessage(int conversationId, SendDirectMessageRequest req)
    {
        var userId = User.GetUserId();
        if (!await IsMemberAsync(conversationId, userId)) return Forbid();

        var error = MessagesController.ValidateAttachments(req.Content, req.Attachments);
        if (error is not null) return BadRequest(error);

        var now = DateTime.UtcNow;
        var message = new DirectMessage
        {
            ConversationId = conversationId,
            AuthorId       = userId,
            Content        = req.Content ?? "",
            ReplyToId      = req.ReplyToId,
            CreatedAt      = now,
            UpdatedAt      = now
        };

        db.DirectMessages.Add(message);
        await db.SaveChangesAsync();

        if (req.Attachments is { Count: > 0 })
        {
            foreach (var a in req.Attachments)
                db.DirectMessageAttachments.Add(new DirectMessageAttachment
                {
                    MessageId = message.Id, FileName = a.FileName, FileUrl = AttachmentStorage.Save(Request, a.DataUrl, a.FileName),
                    FileSize = a.FileSize, MimeType = a.MimeType
                });
            await db.SaveChangesAsync();
        }

        await db.Entry(message).Reference(m => m.Author).LoadAsync();
        await db.Entry(message).Collection(m => m.Attachments).LoadAsync();

        var dto = ToDto(message) with
        {
            Attachments = message.Attachments
                .Select(a => new DirectMessageAttachmentDto(a.Id, a.MessageId, a.FileName, a.FileUrl, a.FileSize, a.MimeType))
                .ToList()
        };
        await hub.Clients.Group(Group(conversationId)).SendAsync("ReceiveDirectMessage", dto);

        // Also push a per-user notification to the other conversation members, so
        // they get a toast even when they haven't opened (joined) this conversation.
        var recipientIds = await db.DirectConversationMembers
            .Where(m => m.ConversationId == conversationId && m.UserId != userId)
            .Select(m => m.UserId.ToString())
            .ToListAsync();
        if (recipientIds.Count > 0)
        {
            await hub.Clients.Users(recipientIds).SendAsync("ReceiveNotification", new
            {
                kind = "dm",
                conversationId,
                authorId = message.AuthorId,
                authorName = message.Author.DisplayName,
                content = message.Content,
                createdAt = message.CreatedAt
            });
        }

        return CreatedAtAction(nameof(GetMessage), new { id = message.Id }, dto);
    }

    // ── PUT /api/dm/messages/{id} ─────────────────────────────────────────────
    public record EditDirectMessageRequest(string Content);

    [HttpPut("messages/{id:long}")]
    public async Task<IActionResult> EditMessage(long id, EditDirectMessageRequest req)
    {
        var userId  = User.GetUserId();
        var message = await db.DirectMessages.FindAsync(id);

        if (message is null)            return NotFound();
        if (message.AuthorId != userId) return Forbid();

        message.Content   = req.Content;
        message.IsEdited  = true;
        message.UpdatedAt = DateTime.UtcNow;

        await db.SaveChangesAsync();
        await db.Entry(message).Reference(m => m.Author).LoadAsync();

        var dto = ToDto(message);
        await hub.Clients.Group(Group(message.ConversationId)).SendAsync("DirectMessageEdited", dto);

        return Ok(dto);
    }

    // ── DELETE /api/dm/messages/{id} ──────────────────────────────────────────
    [HttpDelete("messages/{id:long}")]
    public async Task<IActionResult> DeleteMessage(long id)
    {
        var userId  = User.GetUserId();
        var message = await db.DirectMessages.FindAsync(id);

        if (message is null)            return NotFound();
        if (message.AuthorId != userId) return Forbid();

        var conversationId = message.ConversationId;

        db.DirectMessages.Remove(message);
        await db.SaveChangesAsync();

        await hub.Clients.Group(Group(conversationId)).SendAsync("DirectMessageDeleted", new { id, conversationId });

        return NoContent();
    }

    // ── DELETE /api/dm/conversations/{conversationId}/messages ───────────────
    // Wipes the entire message history for this 1:1 conversation, for both
    // participants — either member can do it since there's no separate
    // "delete for me only" concept here. Also the practical fix for a DM
    // whose history has grown heavy with old base64-inlined image attachments
    // (see AttachmentStorage) — clearing it is the only way to shrink an
    // already-bloated history since that migration isn't retroactive.
    [HttpDelete("conversations/{conversationId:int}/messages")]
    public async Task<IActionResult> ClearConversationMessages(int conversationId)
    {
        if (!await IsMemberAsync(conversationId, User.GetUserId())) return Forbid();

        // ExecuteDeleteAsync issues a direct SQL DELETE instead of loading
        // every row (and its potentially-huge attachment payloads) into
        // memory first — attachments/reactions cascade at the DB level the
        // same way they already do for the single-message delete above.
        await db.DirectMessages.Where(m => m.ConversationId == conversationId).ExecuteDeleteAsync();

        await hub.Clients.Group(Group(conversationId)).SendAsync("ConversationCleared", new { conversationId });

        return NoContent();
    }

    // ── Reactions ─────────────────────────────────────────────────────────────
    public record ReactRequest([Required, MinLength(1), MaxLength(32)] string Emoji);

    // Reactions for a conversation's messages, so the client can render on load.
    // Scoped to `messageIds` (the page the client currently has loaded) when
    // given — without it this would scan every reaction ever left in the
    // conversation's whole history on every poll tick, which is what made
    // chats with a lot of history slow to open.
    [HttpGet("conversations/{conversationId:int}/reactions")]
    public async Task<IActionResult> GetConversationReactions(int conversationId, [FromQuery] string? messageIds)
    {
        if (!await IsMemberAsync(conversationId, User.GetUserId())) return Forbid();

        var query = db.DirectMessageReactions.Where(r => r.Message.ConversationId == conversationId);

        var ids = ParseIds(messageIds);
        if (ids is not null)
            query = query.Where(r => ids.Contains(r.MessageId));

        var reactions = await query
            .Select(r => new DirectMessageReactionDto(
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
    [HttpPost("messages/{id:long}/reactions")]
    public async Task<IActionResult> AddReaction(long id, ReactRequest req)
    {
        var userId  = User.GetUserId();
        var message = await db.DirectMessages.FindAsync(id);
        if (message is null) return NotFound();
        if (!await IsMemberAsync(message.ConversationId, userId)) return Forbid();

        var reaction = await db.DirectMessageReactions
            .FirstOrDefaultAsync(r => r.MessageId == id && r.UserId == userId && r.Emoji == req.Emoji);
        if (reaction is null)
        {
            reaction = new DirectMessageReaction { MessageId = id, UserId = userId, Emoji = req.Emoji, CreatedAt = DateTime.UtcNow };
            db.DirectMessageReactions.Add(reaction);
            await db.SaveChangesAsync();
        }

        await db.Entry(reaction).Reference(r => r.User).LoadAsync();
        var dto = new DirectMessageReactionDto(
            reaction.Id, reaction.MessageId, reaction.UserId, reaction.User.DisplayName, reaction.Emoji, reaction.CreatedAt);

        await hub.Clients.Group(Group(message.ConversationId))
                 .SendAsync("DirectReactionAdded", new { conversationId = message.ConversationId, reaction = dto });

        return Ok(dto);
    }

    // Remove the current user's reaction with the given emoji (emoji as a query param).
    [HttpDelete("messages/{id:long}/reactions")]
    public async Task<IActionResult> RemoveReaction(long id, [FromQuery] string emoji)
    {
        var userId  = User.GetUserId();
        var message = await db.DirectMessages.FindAsync(id);
        if (message is null) return NotFound();
        if (!await IsMemberAsync(message.ConversationId, userId)) return Forbid();

        var reaction = await db.DirectMessageReactions
            .FirstOrDefaultAsync(r => r.MessageId == id && r.UserId == userId && r.Emoji == emoji);
        if (reaction is null) return NoContent();

        db.DirectMessageReactions.Remove(reaction);
        await db.SaveChangesAsync();

        await hub.Clients.Group(Group(message.ConversationId))
                 .SendAsync("DirectReactionRemoved", new { conversationId = message.ConversationId, messageId = id, userId, emoji });

        return NoContent();
    }

    private static DirectMessageDto ToDto(DirectMessage m) =>
        new(m.Id, m.ConversationId, m.AuthorId, m.Author.DisplayName,
            m.Content, m.IsEdited, m.ReplyToId, m.CreatedAt, m.UpdatedAt);
}
