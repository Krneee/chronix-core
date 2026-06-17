using ChronixCore.Data;
using ChronixCore.Model;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/users")]
public class UsersController : ControllerBase
{
    private readonly MyDbContext _dbContext;

    public UsersController(MyDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    // GET /users
    [HttpGet]
    public async Task<IActionResult> GetUsers()
    {
        var users = await _dbContext.Users
            .Select(u => new UserDto(u.Id, u.Username, u.DisplayName, u.AvatarUrl, u.Status))
            .ToListAsync();
        return Ok(users);
    }

    // GET /users/{id}
    [HttpGet("{id}")]
    public async Task<IActionResult> GetUser(int id)
    {
        var user = await _dbContext.GetUserByIdAsync(id);
        if (user is null) return NotFound();
        return Ok(user);
    }

    // POST /users
    [HttpPost]
    public async Task<IActionResult> CreateUser([FromBody] CreateUserRequest request)
    {
        var user = new User
        {
            Username    = request.Username,
            DisplayName = request.DisplayName,
            Email       = request.Email,
            PasswordHash = request.PasswordHash,
            AvatarUrl   = request.AvatarUrl,
            Status      = UserStatus.Offline,
            CreatedAt   = DateTime.UtcNow
        };

        _dbContext.Users.Add(user);
        await _dbContext.SaveChangesAsync();

        var dto = new UserDto(user.Id, user.Username, user.DisplayName, user.AvatarUrl, user.Status);
        return CreatedAtAction(nameof(GetUser), new { id = user.Id }, dto);
    }

    // PATCH /users/{id}
    [HttpPatch("{id}")]
    public async Task<IActionResult> UpdateUser(int id, [FromBody] UpdateUserRequest request)
    {
        var user = await _dbContext.Users.FindAsync(id);
        if (user is null) return NotFound();

        if (request.DisplayName is not null) user.DisplayName = request.DisplayName;
        if (request.AvatarUrl   is not null) user.AvatarUrl   = request.AvatarUrl;
        if (request.Status      is not null) user.Status      = request.Status.Value;

        await _dbContext.SaveChangesAsync();

        var dto = new UserDto(user.Id, user.Username, user.DisplayName, user.AvatarUrl, user.Status);
        return Ok(dto);
    }

    // DELETE /users/{id}
    [HttpDelete("{id}")]
    public async Task<IActionResult> DeleteUser(int id)
    {
        var user = await _dbContext.Users.FindAsync(id);
        if (user is null) return NotFound();

        _dbContext.Users.Remove(user);
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }
}

public record CreateUserRequest(
    string  Username,
    string  DisplayName,
    string  Email,
    string  PasswordHash,
    string? AvatarUrl
);

public record UpdateUserRequest(
    string?     DisplayName,
    string?     AvatarUrl,
    UserStatus? Status
);