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

    // Get /server
    [HttpGet]
    public async Task<IActionResult> GetServers()
    {
        var servers = await _dbContext.Servers
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic))
            .ToListAsync();
        return Ok(servers);
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetServer(int id)
    {
        var server = await _dbContext.GetServerByIdAsync(id);
        if  (server is null) return NotFound();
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
            // The creator becomes the server owner
            OwnerId = User.GetUserId(),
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

        var dto = new ServerDto(server.Id, server.Name, server.Description, server.IconUrl,  server.IsPublic);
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

        await _dbContext.SaveChangesAsync();

        var dto = new ServerDto(server.Id, server.Name, server.Description, server.IconUrl, server.IsPublic);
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
    string Name,
    string Description
);

public record UpdateServer(
    string? Name,
    string? Description
);
