using System.ComponentModel.DataAnnotations;
using System.Linq;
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

    // The fixed set of permissions a role can be granted. Kept as a small static
    // catalog (rather than free-text PermissionId values) so the client always
    // knows exactly which checkboxes to render and what they mean.
    // "administrator" is the one that matters most for authorization checks
    // elsewhere: a role that has it should be treated as having every other
    // permission too, the same way Discord-style admin roles work.
    //
    // IMPORTANT: every Id here must exactly match one of the ChronixCore.Model.Permissions
    // constants actually checked by HasPermissionAsync elsewhere (Channels/Invites/
    // Messages/ServersController) — this catalog previously drifted out of sync
    // ("manage_messages" / "manage_invites" / a nonexistent "mention_everyone"
    // instead of the real "delete_messages" / "create_invite", and "send_messages"
    // was missing entirely), so ticking those checkboxes in the Roles UI silently
    // granted a permission id nothing ever checks — the role looked configured
    // but the capability never actually worked.
    public static readonly IReadOnlyList<PermissionCatalogEntry> PermissionCatalog = new List<PermissionCatalogEntry>
    {
        new(Permissions.Administrator,  "Administrator",   "Full access to everything in this server, bypassing all other permission checks."),
        new(Permissions.ManageServer,   "Manage Server",    "Edit the server's name, icon and description."),
        new(Permissions.ManageRoles,    "Manage Roles",     "Create, edit and delete roles below this one."),
        new(Permissions.ManageChannels, "Manage Channels",  "Create, edit and delete text channels."),
        new(Permissions.KickMembers,    "Kick Members",     "Remove members from the server."),
        new(Permissions.BanMembers,     "Ban Members",      "Permanently ban members from the server."),
        new(Permissions.SendMessages,   "Send Messages",    "Post messages in this server's channels."),
        new(Permissions.DeleteMessages, "Delete Messages",  "Delete messages sent by others."),
        new(Permissions.CreateInvite,   "Create Invite",    "Create and share invites to this server."),
    };

    // GET /api/roles/permissions/catalog
    // Static list of every permission that can be granted to a role, with
    // display labels — lets the client render the create/edit role form
    // without hardcoding permission ids on its own side.
    [HttpGet("permissions/catalog")]
    public IActionResult GetPermissionCatalog() => Ok(PermissionCatalog);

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

    // Creates a new role — server owner only
    [HttpPost]
    public async Task<IActionResult> CreateRole([FromBody] CreateRoleRequest request)
    {
        var server = await _dbContext.Servers.FindAsync(request.ServerId);
        if (server is null) return NotFound();
        if (server.OwnerId != User.GetUserId()) return Forbid();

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

        // Permissions (e.g. "should this role have Administrator rights") can be
        // set right at creation time instead of requiring a second request.
        if (request.PermissionIds is { Count: > 0 })
            await ReplaceRolePermissionsAsync(role.Id, request.PermissionIds);

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return CreatedAtAction(nameof(GetRole), new { id = role.Id }, dto);
    }

    // Fully replaces all fields of an existing role — server owner only
    [HttpPut("{id}")]
    public async Task<IActionResult> UpdateRole(int id, [FromBody] CreateRoleRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (server.OwnerId != User.GetUserId()) return Forbid();

        role.Name = request.Name;
        role.Color = request.Color;
        role.Position = request.Position;
        role.IsDefault = request.IsDefault;

        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return Ok(dto);
    }

    // Partially updates only the provided fields — server owner only
    [HttpPatch("{id}")]
    public async Task<IActionResult> PatchRole(int id, [FromBody] UpdateRoleRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (server.OwnerId != User.GetUserId()) return Forbid();

        role.Name = request.Name ?? role.Name;
        role.Color = request.Color ?? role.Color;
        role.Position = request.Position ?? role.Position;
        role.IsDefault = request.IsDefault ?? role.IsDefault;

        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return Ok(dto);
    }

    // GET /api/roles/{id}/permissions
    // Returns just the permission ids granted to this role (requires membership).
    [HttpGet("{id}/permissions")]
    public async Task<IActionResult> GetRolePermissions(int id)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();
        if (!await _dbContext.IsServerMemberAsync(role.ServerId, User.GetUserId())) return Forbid();

        var permissions = await _dbContext.GetPermissionsByRoleAsync(id);
        return Ok(permissions.Select(p => p.PermissionId).ToList());
    }

    // PUT /api/roles/{id}/permissions
    // Replaces the full set of permissions granted to a role — server owner only.
    [HttpPut("{id}/permissions")]
    public async Task<IActionResult> SetRolePermissions(int id, [FromBody] SetRolePermissionsRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (server.OwnerId != User.GetUserId()) return Forbid();

        var unknown = request.PermissionIds.Where(p => PermissionCatalog.All(c => c.Id != p)).ToList();
        if (unknown.Count > 0) return BadRequest($"Unknown permission id(s): {string.Join(", ", unknown)}");

        await ReplaceRolePermissionsAsync(id, request.PermissionIds);
        return Ok(request.PermissionIds);
    }

    // Clears and re-inserts a role's RolePermission rows in one go — simplest
    // way to apply an edited checkbox list without diffing old vs new.
    private async Task ReplaceRolePermissionsAsync(int roleId, List<string> permissionIds)
    {
        var existing = _dbContext.RolePermissions.Where(rp => rp.RoleId == roleId);
        _dbContext.RolePermissions.RemoveRange(existing);

        foreach (var permissionId in permissionIds.Distinct())
            _dbContext.RolePermissions.Add(new RolePermission { RoleId = roleId, PermissionId = permissionId });

        await _dbContext.SaveChangesAsync();
    }

    // Deletes a role by ID — server owner only
    [HttpDelete("{id}")]
    public async Task<IActionResult> DeleteRole(int id)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        var server = await _dbContext.Servers.FindAsync(role.ServerId);
        if (server is null) return NotFound();
        if (server.OwnerId != User.GetUserId()) return Forbid();

        _dbContext.Roles.Remove(role);
        await _dbContext.SaveChangesAsync();
        return NoContent();
    }
}

public record CreateRoleRequest(
    [Required]                               int    ServerId,
    [Required, MinLength(1), MaxLength(64)]  string Name,
    [Required, RegularExpression(@"^#[0-9A-Fa-f]{6}$")] string Color,
    [Required, Range(0, 1000)]               int    Position,
    bool   IsDefault,
    // Optional so existing callers that don't know about permissions yet still work.
    List<string>? PermissionIds = null
);

public record UpdateRoleRequest(
    [MinLength(1), MaxLength(64)]                        string? Name,
    [RegularExpression(@"^#[0-9A-Fa-f]{6}$")]            string? Color,
    [Range(0, 1000)]                                     int?    Position,
    bool?   IsDefault
);

public record SetRolePermissionsRequest(List<string> PermissionIds);

public record PermissionCatalogEntry(string Id, string Label, string Description);