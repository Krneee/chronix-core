using ChronixCore.Data;
using ChronixCore.Model;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/roles")]
public class RolesController : ControllerBase
{
    private readonly MyDbContext _dbContext;

    public RolesController(MyDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    // Returns all roles as DTOs
    [HttpGet]
    public async Task<IActionResult> GetRoles()
    {
        var roles = await _dbContext.Roles
            .Select(r => new RoleDto(r.Id, r.Name, r.Color, r.Position, r.IsDefault, r.CreatedAt))
            .ToListAsync();
        return Ok(roles);
    }

    // Returns a single role by ID
    [HttpGet("{id}")]
    public async Task<IActionResult> GetRole(int id)
    {
        var role = await _dbContext.GetRoleByIdAsync(id);
        if (role is null) return NotFound();
        return Ok(role);
    }

    // Creates a new role and returns its location
    [HttpPost]
    public async Task<IActionResult> CreateRole([FromBody] CreateRoleRequest request)
    {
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

    // Fully replaces all fields of an existing role
    [HttpPut("{id}")]
    public async Task<IActionResult> UpdateRole(int id, [FromBody] CreateRoleRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        role.Name = request.Name;
        role.Color = request.Color;
        role.Position = request.Position;
        role.IsDefault = request.IsDefault;

        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return Ok(dto);
    }

    // Partially updates only the provided fields
    [HttpPatch("{id}")]
    public async Task<IActionResult> PatchRole(int id, [FromBody] UpdateRoleRequest request)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        role.Name = request.Name ?? role.Name;
        role.Color = request.Color ?? role.Color;
        role.Position = request.Position ?? role.Position;
        role.IsDefault = request.IsDefault ?? role.IsDefault;

        await _dbContext.SaveChangesAsync();

        var dto = new RoleDto(role.Id, role.Name, role.Color, role.Position, role.IsDefault, role.CreatedAt);
        return Ok(dto);
    }

    // Deletes a role by ID
    [HttpDelete("{id}")]
    public async Task<IActionResult> DeleteRole(int id)
    {
        var role = await _dbContext.Roles.FindAsync(id);
        if (role is null) return NotFound();

        _dbContext.Roles.Remove(role);
        await _dbContext.SaveChangesAsync();
        return NoContent();
    }
}

// Used for partial updates — all fields optional
public record UpdateRoleRequest(
    string? Name,
    string? Color,
    int? Position,
    bool? IsDefault
);

// Used for creation and full replacement — all fields required
public record CreateRoleRequest(
    int ServerId,
    string Name,
    string Color,
    int Position,
    bool IsDefault
);