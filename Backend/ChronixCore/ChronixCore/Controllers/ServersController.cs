using System.ComponentModel.DataAnnotations;
using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Authorize]
[Route("api/servers")]
public class ServersController : ControllerBase
{
    private readonly MyDbContext _dbContext;

    public ServersController(MyDbContext dbContext)
    {
        _dbContext = dbContext;
    }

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

        // Only the owner may modify the server
        if (server.OwnerId != User.GetUserId()) return Forbid();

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
    [HttpDelete("{id:int}/members/{userId:int}")]
    public async Task<IActionResult> RemoveMember(int id, int userId)
    {
        var server = await _dbContext.Servers.FindAsync(id);
        if (server is null) return NotFound();

        var currentUserId = User.GetUserId();

        // Either you're removing yourself, or you're the owner kicking someone
        if (userId != currentUserId && server.OwnerId != currentUserId) return Forbid();

        // The owner can't leave their own server — they have to delete it instead
        if (userId == server.OwnerId) return BadRequest("The server owner cannot be removed.");

        var member = await _dbContext.ServerMembers
            .FirstOrDefaultAsync(m => m.ServerId == id && m.UserId == userId);
        if (member is null) return NotFound();

        _dbContext.ServerMembers.Remove(member);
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
