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
}
public record CreateServer(
    string Name,
    string Description
);

public record UpdateServer(
    string? Name,
    string? Description
);
