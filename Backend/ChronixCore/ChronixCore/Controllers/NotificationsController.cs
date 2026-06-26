using System.ComponentModel.DataAnnotations;
using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/notifications")]
[Authorize]
public class NotificationsController(MyDbContext db) : ControllerBase
{
    // ── GET /api/notifications ────────────────────────────────────────────────
    [HttpGet]
    public async Task<IActionResult> GetUnread()
    {
        var userId = User.GetUserId();
        var notifications = await db.GetUnreadNotificationsAsync(userId);
        return Ok(notifications);
    }

    // ── PATCH /api/notifications/{id}/read ────────────────────────────────────
    [HttpPatch("{id:long}/read")]
    public async Task<IActionResult> MarkAsRead(long id)
    {
        var userId       = User.GetUserId();
        var notification = await db.Notifications.FindAsync(id);

        if (notification is null)             return NotFound();
        if (notification.UserId != userId)    return Forbid();

        notification.IsRead = true;
        await db.SaveChangesAsync();

        return NoContent();
    }

    // ── PATCH /api/notifications/read-all ─────────────────────────────────────
    [HttpPatch("read-all")]
    public async Task<IActionResult> MarkAllAsRead()
    {
        var userId = User.GetUserId();

        await db.Notifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true));

        return NoContent();
    }

    // ── DELETE /api/notifications/{id} ────────────────────────────────────────
    [HttpDelete("{id:long}")]
    public async Task<IActionResult> Delete(long id)
    {
        var userId       = User.GetUserId();
        var notification = await db.Notifications.FindAsync(id);

        if (notification is null)             return NotFound();
        if (notification.UserId != userId)    return Forbid();

        db.Notifications.Remove(notification);
        await db.SaveChangesAsync();

        return NoContent();
    }

    // ── GET /api/notifications/settings/{serverId} ────────────────────────────
    [HttpGet("settings/{serverId:int}")]
    public async Task<IActionResult> GetSettings(int serverId)
    {
        var userId = User.GetUserId();
        if (!await db.IsServerMemberAsync(serverId, userId)) return Forbid();

        var settings = await db.GetNotificationSettingsAsync(userId, serverId);
        if (settings is null) return NotFound();
        return Ok(settings);
    }

    // ── PUT /api/notifications/settings/{serverId} ────────────────────────────
    [HttpPut("settings/{serverId:int}")]
    public async Task<IActionResult> UpsertSettings(int serverId, UpdateNotificationSettingsRequest req)
    {
        var userId = User.GetUserId();
        if (!await db.IsServerMemberAsync(serverId, userId)) return Forbid();
        var settings = await db.NotificationSettings
            .FirstOrDefaultAsync(s => s.UserId == userId && s.ServerId == serverId);

        if (settings is null)
        {
            settings = new NotificationSettings
            {
                UserId             = userId,
                ServerId           = serverId,
                MuteAll            = req.MuteAll,
                MuteMentions       = req.MuteMentions,
                MuteDirectMessages = req.MuteDirectMessages
            };
            db.NotificationSettings.Add(settings);
        }
        else
        {
            settings.MuteAll            = req.MuteAll;
            settings.MuteMentions       = req.MuteMentions;
            settings.MuteDirectMessages = req.MuteDirectMessages;
        }

        await db.SaveChangesAsync();

        return Ok(new NotificationSettingsDto(
            settings.Id, settings.UserId, settings.ServerId,
            settings.MuteAll, settings.MuteMentions, settings.MuteDirectMessages));
    }

    public record UpdateNotificationSettingsRequest(
        bool MuteAll,
        bool MuteMentions,
        bool MuteDirectMessages
    );
}