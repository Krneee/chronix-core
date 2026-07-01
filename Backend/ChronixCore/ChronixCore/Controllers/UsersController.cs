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
            .Where(u => !u.IsDisabled)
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

        if (request.Username is not null && request.Username != user.Username)
        {
            var existing = await _dbContext.FindUserByUsernameAsync(request.Username);
            if (existing is not null) return Conflict("This username is already taken.");
            user.Username = request.Username;
        }

        if (request.DisplayName is not null) user.DisplayName = request.DisplayName;
        if (request.AvatarUrl   is not null) user.AvatarUrl   = request.AvatarUrl;
        if (request.Status      is not null) user.Status      = request.Status.Value;
        if (request.Pronouns    is not null) user.Pronouns    = request.Pronouns;
        if (request.AboutMe     is not null) user.AboutMe     = request.AboutMe;

        await _dbContext.SaveChangesAsync();

        var dto = new UserDto(user.Id, user.Username, user.DisplayName, user.AvatarUrl, user.Status, user.Pronouns, user.AboutMe, user.Email);
        return Ok(dto);
    }

    // PATCH /users/{id}/email
    [HttpPatch("{id}/email")]
    public async Task<IActionResult> ChangeEmail(int id, [FromBody] ChangeEmailRequest request)
    {
        if (id != User.GetUserId()) return Forbid();

        var user = await _dbContext.Users.FindAsync(id);
        if (user is null) return NotFound();

        var taken = await _dbContext.Users.AnyAsync(u => u.Email == request.Email && u.Id != id);
        if (taken) return Conflict("This email address is already in use.");

        user.Email = request.Email;
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }

    // POST /users/{id}/change-password
    [HttpPost("{id}/change-password")]
    public async Task<IActionResult> ChangePassword(int id, [FromBody] ChangePasswordRequest request)
    {
        if (id != User.GetUserId()) return Forbid();

        var user = await _dbContext.Users.FindAsync(id);
        if (user is null) return NotFound();

        // Accounts created via Google/Microsoft have no password yet — let them set
        // one for the first time without proving a "current" password that doesn't exist.
        if (user.PasswordHash is not null && !BCrypt.Net.BCrypt.Verify(request.CurrentPassword, user.PasswordHash))
            return Unauthorized("Current password is incorrect.");

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword);
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }

    // POST /users/{id}/disable
    // Deactivates the account (hidden from user lists, can't log in) without
    // deleting any data. Logging in again automatically re-enables it.
    [HttpPost("{id}/disable")]
    public async Task<IActionResult> DisableUser(int id)
    {
        if (id != User.GetUserId()) return Forbid();

        var user = await _dbContext.Users.FindAsync(id);
        if (user is null) return NotFound();

        user.IsDisabled = true;
        await _dbContext.SaveChangesAsync();

        return NoContent();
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

public record ChangePasswordRequest(
    [Required] string CurrentPassword,
    [Required, MinLength(5), MaxLength(100)] string NewPassword
);

public record ChangeEmailRequest(
    [Required, EmailAddress, MaxLength(250)] string Email
);

public record UpdateUserRequest(
    [MaxLength(32), MinLength(3)] string? Username,
    [MaxLength(64)]   string?     DisplayName,
    // Accepts a URL or an inline data URL (uploaded image), so no [Url]/length cap.
    string? AvatarUrl,
    UserStatus? Status,
    [MaxLength(64)]   string?     Pronouns,
    [MaxLength(280)]  string?     AboutMe
);