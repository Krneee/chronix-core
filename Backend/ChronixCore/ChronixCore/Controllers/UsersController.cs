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

    // User creation happens through POST /api/auth/register, where the password
    // is hashed server-side — so there is intentionally no POST /api/users here.

    // PATCH /users/{id}
    [HttpPatch("{id}")]
    public async Task<IActionResult> UpdateUser(int id, [FromBody] UpdateUserRequest request)
    {
        // A user may only modify their own account
        if (id != User.GetUserId()) return Forbid();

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
        // A user may only delete their own account
        if (id != User.GetUserId()) return Forbid();

        var user = await _dbContext.Users.FindAsync(id);
        if (user is null) return NotFound();

        _dbContext.Users.Remove(user);
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }
}

public record UpdateUserRequest(                                                                           
    [MaxLength(64)]   string?     DisplayName,                                                             
    [Url, MaxLength(512)] string? AvatarUrl,                                                               
    UserStatus? Status                                                                   
);   