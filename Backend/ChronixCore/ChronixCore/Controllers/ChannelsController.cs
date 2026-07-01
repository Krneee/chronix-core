using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api")]
[Authorize]
public class ChannelsController(MyDbContext db) : ControllerBase
{
    // ── GET /api/servers/{serverId}/channels ──────────────────────────────────
    // Lists a server's channels, ordered by position. Members only.
    [HttpGet("servers/{serverId:int}/channels")]
    public async Task<IActionResult> GetChannels(int serverId)
    {
        var server = await db.Servers.FindAsync(serverId);
        if (server is null) return NotFound();

        if (!await db.IsServerMemberAsync(serverId, User.GetUserId())) return Forbid();

        var channels = await db.GetChannelsByServerAsync(serverId);
        return Ok(channels);
    }

    // ── GET /api/channels/{id} ────────────────────────────────────────────────
    [HttpGet("channels/{id:int}")]
    public async Task<IActionResult> GetChannel(int id)
    {
        var channel = await db.Channels.FindAsync(id);
        if (channel is null) return NotFound();

        // Must be a member of the channel's server to see it
        if (!await db.IsServerMemberAsync(channel.ServerId, User.GetUserId())) return Forbid();

        return Ok(ToDto(channel));
    }

    // ── POST /api/servers/{serverId}/channels ─────────────────────────────────
    public record CreateChannelRequest(string Name, ChannelType Type, int? Position, string? Topic, bool IsPrivate = false);

    [HttpPost("servers/{serverId:int}/channels")]
    public async Task<IActionResult> CreateChannel(int serverId, CreateChannelRequest req)
    {
        var server = await db.Servers.FindAsync(serverId);
        if (server is null) return NotFound();

        var userId = User.GetUserId();
        if (server.OwnerId != userId && !await db.HasPermissionAsync(serverId, userId, Permissions.ManageChannels))
            return Forbid();

        var channel = new Channels
        {
            ServerId  = serverId,
            Name      = req.Name,
            Type      = req.Type,
            // Default new channels to the end of the existing list
            Position  = req.Position ?? await db.Channels.CountAsync(c => c.ServerId == serverId),
            Topic     = req.Topic,
            IsPrivate = req.IsPrivate,
            CreatedAt = DateTime.UtcNow
        };

        db.Channels.Add(channel);
        await db.SaveChangesAsync();

        return CreatedAtAction(nameof(GetChannel), new { id = channel.Id }, ToDto(channel));
    }

    // ── PUT /api/channels/{id} ────────────────────────────────────────────────
    // All fields optional; only the provided ones are changed.
    public record UpdateChannelRequest(string? Name, int? Position, string? Topic, bool? IsPrivate);

    [HttpPut("channels/{id:int}")]
    public async Task<IActionResult> UpdateChannel(int id, UpdateChannelRequest req)
    {
        var channel = await db.Channels.FindAsync(id);
        if (channel is null) return NotFound();

        var server = await db.Servers.FindAsync(channel.ServerId);
        if (server is null) return NotFound();
        var userId = User.GetUserId();
        if (server.OwnerId != userId && !await db.HasPermissionAsync(channel.ServerId, userId, Permissions.ManageChannels))
            return Forbid();

        if (req.Name is not null)      channel.Name      = req.Name;
        if (req.Position is not null)  channel.Position  = req.Position.Value;
        if (req.Topic is not null)     channel.Topic     = req.Topic;
        if (req.IsPrivate is not null) channel.IsPrivate = req.IsPrivate.Value;

        await db.SaveChangesAsync();
        return Ok(ToDto(channel));
    }

    // ── DELETE /api/channels/{id} ─────────────────────────────────────────────
    [HttpDelete("channels/{id:int}")]
    public async Task<IActionResult> DeleteChannel(int id)
    {
        var channel = await db.Channels.FindAsync(id);
        if (channel is null) return NotFound();

        var server = await db.Servers.FindAsync(channel.ServerId);
        if (server is null) return NotFound();
        var userId = User.GetUserId();
        if (server.OwnerId != userId && !await db.HasPermissionAsync(channel.ServerId, userId, Permissions.ManageChannels))
            return Forbid();

        db.Channels.Remove(channel);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static ChannelDto ToDto(Channels c) =>
        new(c.Id, c.ServerId, c.Name, c.Type, c.Position, c.Topic, c.IsPrivate, c.CreatedAt);
}
