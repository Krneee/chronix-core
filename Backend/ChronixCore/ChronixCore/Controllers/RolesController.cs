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
[Route("api/roles")]
public class RolesController : ControllerBase
{
    private readonly MyDbContext _dbContext;

    public RolesController(MyDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    // Returns all roles for a server — requires membership
    [HttpGet]
    public async Task<IActionResult> GetRoles([FromQuery] int? serverId)
    {
        if (serverId is null) return BadRequest("serverId query parameter is required.");
        if (!await _dbContext.IsServerMemberAsync(serverId.Value, User.GetUserId())) return Forbid();

        var roles = await _dbContext.Roles
            .Where(r => r.ServerId == serverId.Value)
            .Select(r => new RoleDto(r.Id, r.Name, r.Color, r.Position, r.IsDefault, r.CreatedAt))
            .ToListAsync();
        return Ok(roles);
    }

    // Returns a single role by ID — requires membership of the role's server
    [HttpGet("{id}")]
    public async Task<IActionResult> GetRole(int id)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();
        if (!await _dbContext.IsServerMemberAsync(role.ServerId, User.GetUserId())) return Forbid();
        return Ok(new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt));
    }

    // Owner or anyone holding "administrator" may manage role definitions and permissions
    private Task<bool> CanManageRolesAsync(int serverId, int userId) =>
        _dbContext.HasPermissionAsync(serverId, userId, Permissions.Administrator);

    // Creates a new role — owner or administrator only
    [HttpPost]
    public async Task<IActionResult> CreateRole([FromBody] CreateRoleRequest request)
    {
        var server = await _dbContext.Servers.FindAsync(request.ServerId);
        if (server is null) return NotFound();
        if (!await CanManageRolesAsync(request.ServerId, User.GetUserId())) return Forbid();

        var role = new Role
        {
            ServerId = request.ServerId,
            Name = request.Name,
            Color = request.Color,
            Position = request.Position,
            IsDefault = request.IsDefault,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.Roles.Add(role);
        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return CreatedAtAction(nameof(GetRole), new { id = role.Id }, dto);
    }

    // Fully replaces all fields of an existing role — owner or administrator only
    [HttpPut("{id}")]
    public async Task<IActionResult> UpdateRole(int id, [FromBody] CreateRoleRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (!await CanManageRolesAsync(role.ServerId, User.GetUserId())) return Forbid();

        role.Name = request.Name;
        role.Color = request.Color;
        role.Position = request.Position;
        role.IsDefault = request.IsDefault;

        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return Ok(dto);
    }

    // Partially updates only the provided fields — owner or administrator only
    [HttpPatch("{id}")]
    public async Task<IActionResult> PatchRole(int id, [FromBody] UpdateRoleRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (!await CanManageRolesAsync(role.ServerId, User.GetUserId())) return Forbid();

        role.Name = request.Name ?? role.Name;
        role.Color = request.Color ?? role.Color;
        role.Position = request.Position ?? role.Position;
        role.IsDefault = request.IsDefault ?? role.IsDefault;

        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return Ok(dto);
    }

    // Deletes a role by ID — owner or administrator only
    [HttpDelete("{id}")]
    public async Task<IActionResult> DeleteRole(int id)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (!await CanManageRolesAsync(role.ServerId, User.GetUserId())) return Forbid();

        _dbContext.Roles.Remove(role);
        await _dbContext.SaveChangesAsync();
        return NoContent();
    }

    // Returns the permission ids assigned to a role — requires membership of its server
    [HttpGet("{id}/permissions")]
    public async Task<IActionResult> GetRolePermissions(int id)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();
        if (!await _dbContext.IsServerMemberAsync(role.ServerId, User.GetUserId())) return Forbid();

        var permissionIds = await _dbContext.RolePermissions
            .Where(rp => rp.RoleId == id)
            .Select(rp => rp.PermissionId)
            .ToListAsync();
        return Ok(permissionIds);
    }

    // Replaces the full set of permissions assigned to a role — owner or administrator only
    [HttpPut("{id}/permissions")]
    public async Task<IActionResult> SetRolePermissions(int id, [FromBody] SetRolePermissionsRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();
        if (!await CanManageRolesAsync(role.ServerId, User.GetUserId())) return Forbid();

        var requested = (request.PermissionIds ?? []).Distinct().ToList();
        var invalid = requested.Where(p => !Permissions.IsValid(p)).ToList();
        if (invalid.Count > 0) return BadRequest($"Unknown permission id(s): {string.Join(", ", invalid)}");

        var existing = await _dbContext.RolePermissions.Where(rp => rp.RoleId == id).ToListAsync();
        _dbContext.RolePermissions.RemoveRange(existing);
        foreach (var permissionId in requested)
            _dbContext.RolePermissions.Add(new RolePermission { RoleId = id, PermissionId = permissionId });

        await _dbContext.SaveChangesAsync();
        return Ok(requested);
    }
}

public record CreateRoleRequest(                                                                           
    [Required]                               int    ServerId,                                              
    [Required, MinLength(1), MaxLength(64)]  string Name,                                                  
    [Required, RegularExpression(@"^#[0-9A-Fa-f]{6}$")] string Color,                                      
    [Required, Range(0, 1000)]               int    Position,                                              
    bool   IsDefault                                              
);                                                                                                         
                                                                                                             
public record UpdateRoleRequest(
    [MinLength(1), MaxLength(64)]                        string? Name,
    [RegularExpression(@"^#[0-9A-Fa-f]{6}$")]            string? Color,
    [Range(0, 1000)]                                     int?    Position,
    bool?   IsDefault
);

public record SetRolePermissionsRequest(List<string>? PermissionIds);