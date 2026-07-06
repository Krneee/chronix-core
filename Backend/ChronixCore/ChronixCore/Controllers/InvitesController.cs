using ChronixCore.Data;
using ChronixCore.Hubs;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;

namespace ChronixCore.Controllers;

[ApiController]
[Authorize]
public class InvitesController(MyDbContext db, IHubContext<ChatHub> hub) : ControllerBase
{
    // ── Link Invites ──────────────────────────────────────────────────────────

    // POST /api/servers/{serverId}/invites
    [HttpPost("api/servers/{serverId:int}/invites")]
    public async Task<IActionResult> CreateInvite(int serverId, CreateInviteRequest req)
    {
        var userId = User.GetUserId();
        var server = await db.Servers.FindAsync(serverId);
        if (server is null) return NotFound();

        if (server.OwnerId != userId && !await db.HasPermissionAsync(serverId, userId, Permissions.CreateInvite))
            return Forbid();

        var code = Guid.NewGuid().ToString("N")[..8];
        var invite = new Invite
        {
            ServerId  = serverId,
            CreatorId = userId,
            Code      = code,
            MaxUses   = req.MaxUses,
            CreatedAt = DateTime.UtcNow,
            ExpiresAt = DateTime.UtcNow.AddHours(req.ExpiresInHours)
        };

        db.Invites.Add(invite);
        await db.SaveChangesAsync();

        return Ok(new InviteDto(invite.Id, invite.Code, invite.MaxUses, invite.UsesCount, invite.ExpiresAt, User.Identity!.Name!));
    }

    // GET /api/servers/{serverId}/invites
    [HttpGet("api/servers/{serverId:int}/invites")]
    public async Task<IActionResult> GetServerInvites(int serverId)
    {
        var userId = User.GetUserId();

        if (!await db.ServerMembers.AnyAsync(m => m.ServerId == serverId && m.UserId == userId))
            return Forbid();

        var invites = await db.GetActiveInvitesAsync(serverId);
        return Ok(invites);
    }

    // GET /api/invites/{code}
    // Public preview — no auth needed so the frontend can show server info before joining
    [HttpGet("api/invites/{code}")]
    [AllowAnonymous]
    public async Task<IActionResult> GetInviteByCode(string code)
    {
        var invite = await db.Invites
            .Where(i => i.Code == code && i.TargetUserId == null && i.ExpiresAt > DateTime.UtcNow
                        && (i.MaxUses == 0 || i.UsesCount < i.MaxUses))
            .Select(i => new InviteDto(i.Id, i.Code, i.MaxUses, i.UsesCount, i.ExpiresAt, i.Creator.Username))
            .FirstOrDefaultAsync();

        if (invite is null) return NotFound("Invite not found or expired.");
        return Ok(invite);
    }

    // POST /api/invites/{code}/join
    [HttpPost("api/invites/{code}/join")]
    public async Task<IActionResult> JoinByCode(string code)
    {
        var userId = User.GetUserId();
        var invite = await db.FindInviteByCodeAsync(code);

        if (invite is null || invite.TargetUserId != null)
            return NotFound("Invite not found.");

        if (invite.ExpiresAt < DateTime.UtcNow)
            return BadRequest("Invite has expired.");

        if (invite.MaxUses > 0 && invite.UsesCount >= invite.MaxUses)
            return BadRequest("Invite has reached its maximum uses.");

        if (await db.IsBannedAsync(invite.ServerId, userId))
            return Forbid();

        if (await db.IsServerMemberAsync(invite.ServerId, userId))
            return Conflict("You are already a member of this server.");

        db.ServerMembers.Add(new ServerMember { ServerId = invite.ServerId, UserId = userId, JoinedAt = DateTime.UtcNow });

        if (invite.MaxUses > 0)
        {
            // Atomically increment only if the limit has not been reached by a concurrent request
            var updated = await db.Invites
                .Where(i => i.Id == invite.Id && i.UsesCount < i.MaxUses)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.UsesCount, i => i.UsesCount + 1));
            if (updated == 0)
                return BadRequest("Invite has reached its maximum uses.");
        }

        await db.SaveChangesAsync();

        return Ok(await db.GetServerByIdAsync(invite.ServerId));
    }

    // DELETE /api/invites/{code}
    [HttpDelete("api/invites/{code}")]
    public async Task<IActionResult> DeleteInvite(string code)
    {
        var userId = User.GetUserId();
        var invite = await db.FindInviteByCodeAsync(code);

        if (invite is null) return NotFound();
        if (invite.CreatorId != userId) return Forbid();

        db.Invites.Remove(invite);
        await db.SaveChangesAsync();
        return NoContent();
    }

    // ── Direct Invites ────────────────────────────────────────────────────────

    // POST /api/servers/{serverId}/invites/send
    [HttpPost("api/servers/{serverId:int}/invites/send")]
    public async Task<IActionResult> SendDirectInvite(int serverId, SendDirectInviteRequest req)
    {
        var userId = User.GetUserId();

        // Owner or a member with "create_invite" may invite people to the server.
        var server = await db.Servers.FindAsync(serverId);
        if (server is null) return NotFound("Server not found.");
        if (server.OwnerId != userId && !await db.HasPermissionAsync(serverId, userId, Permissions.CreateInvite))
            return Forbid();

        if (!await db.Users.AnyAsync(u => u.Id == req.TargetUserId))
            return NotFound("Target user not found.");

        if (await db.IsServerMemberAsync(serverId, req.TargetUserId))
            return Conflict("User is already a member of this server.");

        var alreadyPending = await db.Invites.AnyAsync(i =>
            i.ServerId == serverId && i.TargetUserId == req.TargetUserId && i.Status == InviteStatus.Pending && i.ExpiresAt > DateTime.UtcNow);

        if (alreadyPending)
            return Conflict("A pending invite for this user already exists.");

        var invite = new Invite
        {
            ServerId     = serverId,
            CreatorId    = userId,
            TargetUserId = req.TargetUserId,
            Code         = Guid.NewGuid().ToString("N")[..8],
            Status       = InviteStatus.Pending,
            CreatedAt    = DateTime.UtcNow,
            ExpiresAt    = DateTime.UtcNow.AddDays(7)
        };

        db.Invites.Add(invite);
        await db.SaveChangesAsync();

        // invite.Server isn't loaded after the insert, and User.Identity.Name is null
        // because inbound claim mapping is disabled — fetch both explicitly so the
        // response DTO doesn't throw a NullReferenceException.
        var creatorName = await db.Users.Where(u => u.Id == userId).Select(u => u.Username).FirstAsync();

        var dto = new DirectInviteDto(invite.Id, invite.ServerId, server.Name, creatorName, invite.Status, invite.CreatedAt, invite.ExpiresAt);

        // Live-push to the invitee so it shows up immediately (toast + sidebar)
        // instead of only appearing after their next reload.
        await hub.Clients.User(req.TargetUserId.ToString()).SendAsync("ServerInviteReceived", dto);

        return StatusCode(201, dto);
    }

    // GET /api/invites/received
    [HttpGet("api/invites/received")]
    public async Task<IActionResult> GetReceivedInvites()
    {
        var invites = await db.GetReceivedInvitesAsync(User.GetUserId());
        return Ok(invites);
    }

    // POST /api/invites/{id}/accept
    [HttpPost("api/invites/{id:int}/accept")]
    public async Task<IActionResult> AcceptInvite(int id)
    {
        var userId = User.GetUserId();
        var invite = await db.Invites.FindAsync(id);

        if (invite is null || invite.TargetUserId != userId) return NotFound();
        if (invite.Status != InviteStatus.Pending)           return BadRequest("Invite is no longer pending.");
        if (invite.ExpiresAt < DateTime.UtcNow)              return BadRequest("Invite has expired.");

        if (await db.IsBannedAsync(invite.ServerId, userId))
            return Forbid();

        if (await db.IsServerMemberAsync(invite.ServerId, userId))
            return Conflict("You are already a member of this server.");

        db.ServerMembers.Add(new ServerMember { ServerId = invite.ServerId, UserId = userId, JoinedAt = DateTime.UtcNow });
        invite.Status = InviteStatus.Accepted;
        await db.SaveChangesAsync();

        return Ok(await db.GetServerByIdAsync(invite.ServerId));
    }

    // DELETE /api/invites/{id}/decline
    [HttpDelete("api/invites/{id:int}/decline")]
    public async Task<IActionResult> DeclineInvite(int id)
    {
        var userId = User.GetUserId();
        var invite = await db.Invites.FindAsync(id);

        if (invite is null || invite.TargetUserId != userId) return NotFound();
        if (invite.Status != InviteStatus.Pending)           return BadRequest("Invite is no longer pending.");

        invite.Status = InviteStatus.Declined;
        await db.SaveChangesAsync();
        return NoContent();
    }
}

public record CreateInviteRequest(
    [Range(0, 1000)] int MaxUses        = 0,
    [Range(1, 720)]  int ExpiresInHours = 24
);

public record SendDirectInviteRequest(
    [Required] int TargetUserId
);