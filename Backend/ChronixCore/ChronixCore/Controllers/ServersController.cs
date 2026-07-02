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
[Authorize]
[Route("api/servers")]
public class ServersController : ControllerBase
{
    private readonly MyDbContext _dbContext;
    private readonly IHubContext<ChatHub> _hub;

    public ServersController(MyDbContext dbContext, IHubContext<ChatHub> hub)
    {
        _dbContext = dbContext;
        _hub = hub;
    }

    // Pushes a live "you were removed from a server" alert to the affected
    // user. Sent on kick/ban (never on a self-initiated leave). Reuses the
    // same "ReceiveNotification" channel the client already listens on for
    // DMs and mentions; the "server_removed" kind tells the client to store
    // it as a server alert and show the right toast.
    private Task NotifyRemovedAsync(int userId, int serverId, string serverName, string action) =>
        _hub.Clients.User(userId.ToString()).SendAsync("ReceiveNotification", new
        {
            kind = "server_removed",
            action, // "kicked" or "banned"
            serverId,
            serverName,
            createdAt = DateTime.UtcNow
        });

    // Pushes a live "you are now the owner" alert — sent both when the owner
    // leaves (auto-transfer to the longest-tenured other member) and when the
    // owner explicitly hands ownership to someone.
    private Task NotifyNewOwnerAsync(int userId, int serverId, string serverName) =>
        _hub.Clients.User(userId.ToString()).SendAsync("ReceiveNotification", new
        {
            kind = "server_owner_transferred",
            serverId,
            serverName,
            createdAt = DateTime.UtcNow
        });

    // GET /api/servers — returns only public servers
    [HttpGet]
    public async Task<IActionResult> GetServers()
    {
        var servers = await _dbContext.GetPublicServersAsync();
        return Ok(servers);
    }

    // GET /api/servers/mine
    // All servers the authenticated user is a member of.
    // The literal "mine" never collides with the {id:int} route below.
    [HttpGet("mine")]
    public async Task<IActionResult> GetMyServers()
    {
        var servers = await _dbContext.GetServersByMemberAsync(User.GetUserId());
        return Ok(servers);
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetServer(int id)
    {
        var server = await _dbContext.GetServerByIdAsync(id);
        if (server is null) return NotFound();
        if (!server.IsPublic && !await _dbContext.IsServerMemberAsync(id, User.GetUserId())) return Forbid();
        return Ok(server);
    }
    // Post /server
    [HttpPost]
    public async Task<IActionResult> CreateServer([FromBody] CreateServer request)
    {
        var server = new Server
        {
            Name = request.Name,
            Description = request.Description,
            IconUrl = request.IconUrl,
            // The creator becomes the server owner
            OwnerId = User.GetUserId(),
            IsPublic = request.IsPublic,
            CreatedAt = DateTime.UtcNow
        };
        // The owner is also a regular member, so they appear in the member list.
        // Linking via the navigation property lets EF save both in one transaction
        // and fill in the ServerId once the server gets its key.
        server.Members.Add(new ServerMember
        {
            UserId = server.OwnerId,
            JoinedAt = DateTime.UtcNow
        });

        _dbContext.Servers.Add(server);
        await _dbContext.SaveChangesAsync();

        // Every new server starts with a default text channel so members can chat right away.
        _dbContext.Channels.Add(new Channels
        {
            ServerId  = server.Id,
            Name      = "allgemein",
            Type      = ChannelType.Text,
            Position  = 0,
            CreatedAt = DateTime.UtcNow
        });

        // ...and a default role granting the base permissions every member needs.
        // IsDefault roles apply to all members implicitly, so no explicit assignment is needed.
        var defaultRole = new Role
        {
            ServerId  = server.Id,
            Name      = "Mitglied",
            Color     = "#99aab5",
            Position  = 0,
            IsDefault = true,
            CreatedAt = DateTime.UtcNow
        };
        _dbContext.Roles.Add(defaultRole);
        await _dbContext.SaveChangesAsync();

        _dbContext.RolePermissions.AddRange(
            new RolePermission { RoleId = defaultRole.Id, PermissionId = Permissions.SendMessages },
            new RolePermission { RoleId = defaultRole.Id, PermissionId = Permissions.CreateInvite }
        );
        await _dbContext.SaveChangesAsync();

        var dto = new ServerDto(server.Id, server.Name, server.Description, server.IconUrl, server.IsPublic, server.OwnerId);
        return CreatedAtAction(nameof(GetServer), new { id = server.Id }, dto);
    }
    
    // Patch /users/{id}
    [HttpPut("{id:int}")]

    public async Task<IActionResult> UpdateServer(int id, [FromBody] UpdateServer request)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        // Owner, or a member with the "manage_server" permission, may modify the server
        var userId = User.GetUserId();
        if (server.OwnerId != userId && !await _dbContext.HasPermissionAsync(id, userId, Permissions.ManageServer))
            return Forbid();

        if (request.Name is not null) server.Name = request.Name;
        if (request.Description is not null) server.Description = request.Description;
        if (request.IconUrl is not null) server.IconUrl = request.IconUrl;

        await _dbContext.SaveChangesAsync();

        var dto = new ServerDto(server.Id, server.Name, server.Description, server.IconUrl, server.IsPublic, server.OwnerId);
        return Ok(dto);
    }
    
    // DELETE /users/{id}
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> DeleteServer(int id)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        // Only the owner may delete the server
        if (server.OwnerId != User.GetUserId()) return Forbid();

        _dbContext.Servers.Remove(server);
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }

    // POST /api/servers/{id}/members
    // Lets the authenticated user join a server themselves.
    [HttpPost("{id:int}/members")]
    public async Task<IActionResult> JoinServer(int id)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        // Until invites exist, only public servers can be joined freely.
        // Private servers will require an invite code later.
        if (!server.IsPublic) return Forbid();

        var userId = User.GetUserId();

        if (await _dbContext.IsBannedAsync(id, userId))
            return Forbid();

        // The unique index already guards duplicates; check first for a clean 409.
        if (await _dbContext.IsServerMemberAsync(id, userId))
            return Conflict("You are already a member of this server.");

        var member = new ServerMember
        {
            ServerId = id,
            UserId   = userId,
            JoinedAt = DateTime.UtcNow
        };
        _dbContext.ServerMembers.Add(member);
        await _dbContext.SaveChangesAsync();

        var user = await _dbContext.GetUserByIdAsync(userId);
        var dto = new ServerMemberDto(member.Id, member.ServerId, member.Nickname, member.JoinedAt, user!);
        return CreatedAtAction(nameof(GetMembers), new { id }, dto);
    }

    // GET /api/servers/{id}/members
    [HttpGet("{id:int}/members")]
    public async Task<IActionResult> GetMembers(int id)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        // Only members may view the member list of a server
        if (!await _dbContext.IsServerMemberAsync(id, User.GetUserId())) return Forbid();

        var members = await _dbContext.GetServerMembersAsync(id);
        return Ok(members);
    }

    // DELETE /api/servers/{id}/members/{userId}
    // A user can leave a server themselves; the owner may remove anyone else.
    // If the owner leaves, ownership auto-transfers to whoever has been a
    // member the longest (nobody else can force the owner out this way).
    [HttpDelete("{id:int}/members/{userId:int}")]
    public async Task<IActionResult> RemoveMember(int id, int userId)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var currentUserId = User.GetUserId();

        // Either you're removing yourself, or you're the owner / a member with "kick_members" kicking someone
        if (userId != currentUserId
            && server.OwnerId != currentUserId
            && !await _dbContext.HasPermissionAsync(id, currentUserId, Permissions.KickMembers))
            return Forbid();

        if (userId == server.OwnerId)
        {
            // Only the owner themself may trigger this — nobody else can force the owner out
            if (currentUserId != userId) return Forbid();

            var nextOwner = await _dbContext.ServerMembers
                .Where(m => m.ServerId == id && m.UserId != server.OwnerId)
                .OrderBy(m => m.JoinedAt)
                .FirstOrDefaultAsync();

            if (nextOwner is null)
                return BadRequest("You're the only member of this server — delete it instead of leaving.");

            server.OwnerId = nextOwner.UserId;

            var leavingMember = await _dbContext.ServerMembers
                .FirstOrDefaultAsync(m => m.ServerId == id && m.UserId == userId);
            if (leavingMember is not null) _dbContext.ServerMembers.Remove(leavingMember);

            await _dbContext.SaveChangesAsync();
            await NotifyNewOwnerAsync(nextOwner.UserId, id, server.Name);

            return NoContent();
        }

        var member = await _dbContext.ServerMembers
            .FirstOrDefaultAsync(m => m.ServerId == id && m.UserId == userId);
        if (member is null) return NotFound();

        _dbContext.ServerMembers.Remove(member);
        await _dbContext.SaveChangesAsync();

        // Only tell them if they were kicked by someone else — a normal
        // self-leave doesn't need a "you were removed" alert.
        if (userId != currentUserId)
            await NotifyRemovedAsync(userId, id, server.Name, "kicked");

        return NoContent();
    }

    // PUT /api/servers/{id}/owner
    // Hands ownership to another existing member — owner only. The previous
    // owner keeps their membership, just as a regular member from then on.
    [HttpPut("{id:int}/owner")]
    public async Task<IActionResult> TransferOwnership(int id, [FromBody] TransferOwnershipRequest request)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var currentUserId = User.GetUserId();
        if (server.OwnerId != currentUserId) return Forbid();

        if (request.NewOwnerId == currentUserId)
            return BadRequest("You are already the owner.");
        if (!await _dbContext.IsServerMemberAsync(id, request.NewOwnerId))
            return BadRequest("The new owner must already be a member of this server.");

        server.OwnerId = request.NewOwnerId;
        await _dbContext.SaveChangesAsync();

        await NotifyNewOwnerAsync(request.NewOwnerId, id, server.Name);

        var dto = new ServerDto(server.Id, server.Name, server.Description, server.IconUrl, server.IsPublic, server.OwnerId);
        return Ok(dto);
    }

    // GET /api/servers/{id}/members/me/permissions
    // Effective permission ids for the current user in this server — lets the
    // client decide which management actions to show without duplicating the logic.
    [HttpGet("{id:int}/members/me/permissions")]
    public async Task<IActionResult> GetMyPermissions(int id)
    {
        var userId = User.GetUserId();
        if (!await _dbContext.IsServerMemberAsync(id, userId)) return Forbid();

        var permissions = await _dbContext.GetEffectivePermissionIdsAsync(id, userId);
        return Ok(permissions);
    }

    // GET /api/servers/{id}/members/{userId}/roles
    // Role ids explicitly assigned to a member (does not include implicit default roles).
    [HttpGet("{id:int}/members/{userId:int}/roles")]
    public async Task<IActionResult> GetMemberRoles(int id, int userId)
    {
        if (!await _dbContext.IsServerMemberAsync(id, User.GetUserId())) return Forbid();

        var member = await _dbContext.ServerMembers.FirstOrDefaultAsync(m => m.ServerId == id && m.UserId == userId);
        if (member is null) return NotFound();

        var roleIds = await _dbContext.MemberRoles
            .Where(mr => mr.ServerMemberId == member.Id)
            .Select(mr => mr.RoleId)
            .ToListAsync();
        return Ok(roleIds);
    }

    // PUT /api/servers/{id}/members/{userId}/roles
    // Replaces the full set of roles assigned to a member — owner or "manage_roles" only.
    [HttpPut("{id:int}/members/{userId:int}/roles")]
    public async Task<IActionResult> SetMemberRoles(int id, int userId, [FromBody] SetMemberRolesRequest request)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var currentUserId = User.GetUserId();
        if (server.OwnerId != currentUserId && !await _dbContext.HasPermissionAsync(id, currentUserId, Permissions.ManageRoles))
            return Forbid();

        if (userId == server.OwnerId) return BadRequest("The server owner's roles cannot be changed.");

        var member = await _dbContext.ServerMembers.FirstOrDefaultAsync(m => m.ServerId == id && m.UserId == userId);
        if (member is null) return NotFound();

        var requestedRoleIds = (request.RoleIds ?? []).Distinct().ToList();
        var validRoleIds = await _dbContext.Roles
            .Where(r => r.ServerId == id && requestedRoleIds.Contains(r.Id))
            .Select(r => r.Id)
            .ToListAsync();
        if (validRoleIds.Count != requestedRoleIds.Count)
            return BadRequest("One or more role ids do not belong to this server.");

        var existing = await _dbContext.MemberRoles.Where(mr => mr.ServerMemberId == member.Id).ToListAsync();
        _dbContext.MemberRoles.RemoveRange(existing);
        foreach (var roleId in validRoleIds)
            _dbContext.MemberRoles.Add(new MemberRole { ServerMemberId = member.Id, RoleId = roleId, AssignedAt = DateTime.UtcNow });

        await _dbContext.SaveChangesAsync();
        return Ok(validRoleIds);
    }

    // GET /api/servers/{id}/bans
    [HttpGet("{id:int}/bans")]
    public async Task<IActionResult> GetBans(int id)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var userId = User.GetUserId();
        if (server.OwnerId != userId && !await _dbContext.HasPermissionAsync(id, userId, Permissions.BanMembers))
            return Forbid();

        return Ok(await _dbContext.GetBansByServerAsync(id));
    }

    // POST /api/servers/{id}/bans/{userId}
    // Bans a user: removes their membership (if any) and records the ban so they can't rejoin.
    [HttpPost("{id:int}/bans/{userId:int}")]
    public async Task<IActionResult> BanMember(int id, int userId, [FromBody] BanMemberRequest? request)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var currentUserId = User.GetUserId();
        if (server.OwnerId != currentUserId && !await _dbContext.HasPermissionAsync(id, currentUserId, Permissions.BanMembers))
            return Forbid();

        if (userId == server.OwnerId) return BadRequest("The server owner cannot be banned.");
        if (await _dbContext.IsBannedAsync(id, userId)) return Conflict("User is already banned.");

        var member = await _dbContext.ServerMembers.FirstOrDefaultAsync(m => m.ServerId == id && m.UserId == userId);
        if (member is not null) _dbContext.ServerMembers.Remove(member);

        _dbContext.ServerBans.Add(new ServerBan
        {
            ServerId = id,
            UserId = userId,
            BannedById = currentUserId,
            Reason = request?.Reason,
            CreatedAt = DateTime.UtcNow
        });

        await _dbContext.SaveChangesAsync();

        await NotifyRemovedAsync(userId, id, server.Name, "banned");

        return NoContent();
    }

    // DELETE /api/servers/{id}/bans/{userId}
    [HttpDelete("{id:int}/bans/{userId:int}")]
    public async Task<IActionResult> UnbanMember(int id, int userId)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var currentUserId = User.GetUserId();
        if (server.OwnerId != currentUserId && !await _dbContext.HasPermissionAsync(id, currentUserId, Permissions.BanMembers))
            return Forbid();

        var ban = await _dbContext.ServerBans.FirstOrDefaultAsync(b => b.ServerId == id && b.UserId == userId);
        if (ban is null) return NotFound();

        _dbContext.ServerBans.Remove(ban);
        await _dbContext.SaveChangesAsync();
        return NoContent();
    }
}
public record CreateServer(
    [Required, MinLength(2), MaxLength(100)] string? Name,
    [MaxLength(1024)] string? Description,
    string? IconUrl = null,
    bool IsPublic = false
);

public record UpdateServer(
    [Required, MaxLength(100)] string? Name,
    [MaxLength(1024)] string? Description,
    string? IconUrl = null
);

public record SetMemberRolesRequest(List<int>? RoleIds);

public record BanMemberRequest([MaxLength(500)] string? Reason);

public record TransferOwnershipRequest([Required] int NewOwnerId);
