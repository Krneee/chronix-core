using System.ComponentModel.DataAnnotations;
using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/auth")]
[AllowAnonymous]
public class AuthController : ControllerBase
{
    private readonly MyDbContext _dbContext;
    private readonly ITokenService _tokenService;

    public AuthController(MyDbContext dbContext, ITokenService tokenService)
    {
        _dbContext = dbContext;
        _tokenService = tokenService;
    }

    // POST /api/auth/register
    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request)
    {
        // Username and email must be unique across all accounts
        var taken = await _dbContext.Users.AnyAsync(u =>
            u.Username == request.Username || u.Email == request.Email);

        if (taken)
            return Conflict("Username or email is already in use.");

        var user = new User
        {
            Username     = request.Username,
            DisplayName  = request.DisplayName,
            Email        = request.Email,
            // Hash on the server — the plain password never gets persisted
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Status       = UserStatus.Offline,
            CreatedAt    = DateTime.UtcNow,
            UpdatedAt    = DateTime.UtcNow
        };

        _dbContext.Users.Add(user);
        await _dbContext.SaveChangesAsync();

        var token = _tokenService.CreateToken(user);
        var dto = new UserDto(user.Id, user.Username, user.DisplayName, user.AvatarUrl, user.Status, Email: user.Email);
        return Ok(new AuthResponse(token, dto));
    }

    // POST /api/auth/login
    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginRequest request)
    {
        var user = await _dbContext.FindUserByEmailAsync(request.Email);

        // Same generic response whether the email is unknown or the password is wrong,
        // so we don't leak which emails are registered.
        if (user is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
            return Unauthorized("Invalid email or password.");

        // Logging back in re-enables a previously disabled (deactivated) account.
        if (user.IsDisabled)
        {
            user.IsDisabled = false;
            await _dbContext.SaveChangesAsync();
        }

        var token = _tokenService.CreateToken(user);
        var dto = new UserDto(user.Id, user.Username, user.DisplayName, user.AvatarUrl, user.Status, Email: user.Email);
        return Ok(new AuthResponse(token, dto));
    }
}

public record RegisterRequest(
    [Required, MinLength(3), MaxLength(45)] string Username,
    [Required, MinLength(2), MaxLength(45)] string DisplayName,
    [Required, EmailAddress, MaxLength(250)] string Email,
    [Required, MinLength(5), MaxLength(100)] string Password
);

public record LoginRequest(
    [Required, MinLength(3), MaxLength(250)] string Email,
    [Required]                               string Password 
);

public record AuthResponse(string Token, UserDto User);
