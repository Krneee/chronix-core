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
    private readonly IExternalAuthService _externalAuthService;
    private readonly IConfiguration _config;

    public AuthController(MyDbContext dbContext, ITokenService tokenService, IExternalAuthService externalAuthService, IConfiguration config)
    {
        _dbContext = dbContext;
        _tokenService = tokenService;
        _externalAuthService = externalAuthService;
        _config = config;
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

        // Same generic response whether the email is unknown, the account has no
        // local password (it was created via Google/Microsoft), or the password is
        // wrong — so we don't leak which case applies.
        if (user is null || user.PasswordHash is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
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

    // GET /api/auth/oauth/{provider}/config
    // Hands the client the provider's client ID so it can build the
    // authorization URL itself. Client IDs aren't secret — they're already
    // visible in that URL — the client secret never leaves this server.
    // "platform" picks which registered OAuth client to use: the desktop
    // (Electron) app and the browser Web app need separate client
    // registrations (Google's Desktop client type only accepts loopback
    // redirects, and GitHub OAuth Apps only support one fixed callback URL
    // each — neither can point at a real web origin), see OAuth:{provider}:Web
    // in appsettings.json.
    [HttpGet("oauth/{provider}/config")]
    public IActionResult GetOAuthConfig(string provider, [FromQuery] string platform = "desktop")
    {
        var clientId = GetOAuthConfigSection(provider, platform)["ClientId"] ?? "";
        return Ok(new { clientId });
    }

    private IConfigurationSection GetOAuthConfigSection(string provider, string platform) =>
        platform == "web" ? _config.GetSection($"OAuth:{provider}:Web") : _config.GetSection($"OAuth:{provider}");

    // POST /api/auth/oauth/{provider}
    // Signs in (or transparently registers) a user via Google/Microsoft. The
    // client has already run the provider's authorization-code (+ PKCE for
    // Google) dance and hands us the resulting code — we do the actual token
    // exchange and ID token verification here, server-side, so the client can
    // never just assert "I am user X".
    [HttpPost("oauth/{provider}")]
    public async Task<IActionResult> OAuthLogin(string provider, [FromBody] OAuthLoginRequest request, [FromQuery] string platform = "desktop")
    {
        ExternalTokenResult result;
        try
        {
            result = await _externalAuthService.ExchangeCodeAsync(provider, request.Code, request.CodeVerifier, request.RedirectUri, platform);
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(ex.Message);
        }

        var link = await _dbContext.FindOAuthProviderAsync(provider, result.ProviderUserId);
        User user;

        if (link is not null)
        {
            user = await _dbContext.Users.FindAsync(link.UserId)
                ?? throw new InvalidOperationException("Linked OAuth provider points at a user that no longer exists.");
        }
        else
        {
            // No link yet — fall back to matching by e-mail (the provider already
            // verified it) so someone who registered with a password can sign in
            // with the matching Google/Microsoft account without creating a
            // duplicate profile, then link this provider to that account.
            user = await _dbContext.FindUserByEmailAsync(result.Email) ?? await CreateUserFromExternalAsync(result);
        }

        await _dbContext.HandleOAuthCallbackAsync(
            user.Id, provider, result.ProviderUserId, result.AccessToken, result.RefreshToken, result.AccessTokenExpiresAt);

        // Logging in via a linked provider re-enables a previously disabled account,
        // same as a normal email/password login.
        if (user.IsDisabled)
        {
            user.IsDisabled = false;
            await _dbContext.SaveChangesAsync();
        }

        var token = _tokenService.CreateToken(user);
        var dto = new UserDto(user.Id, user.Username, user.DisplayName, user.AvatarUrl, user.Status, Email: user.Email);
        return Ok(new AuthResponse(token, dto));
    }

    private async Task<User> CreateUserFromExternalAsync(ExternalTokenResult result)
    {
        var username = await GenerateUniqueUsernameAsync(result.Email);
        var user = new User
        {
            Username = username,
            DisplayName = string.IsNullOrWhiteSpace(result.Name) ? username : result.Name,
            Email = result.Email,
            PasswordHash = null,
            IsVerified = true, // the provider already verified this e-mail address
            Status = UserStatus.Offline,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow,
        };

        _dbContext.Users.Add(user);
        await _dbContext.SaveChangesAsync();
        return user;
    }

    // Derives a valid, unique username from an e-mail address (e.g.
    // "jane.doe@gmail.com" -> "janedoe", "janedoe1" if that's taken, ...).
    private async Task<string> GenerateUniqueUsernameAsync(string email)
    {
        var localPart = email.Split('@')[0];
        var basis = new string(localPart.Where(char.IsLetterOrDigit).ToArray());
        if (basis.Length < 3) basis = (basis + "user").PadRight(3, '0');
        if (basis.Length > 28) basis = basis[..28];

        var candidate = basis;
        var suffix = 0;
        while (await _dbContext.FindUserByUsernameAsync(candidate) is not null)
        {
            suffix++;
            candidate = $"{basis}{suffix}";
        }

        return candidate;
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

public record OAuthLoginRequest(
    [Required] string Code,
    // Only Google uses PKCE; GitHub's plain OAuth2 flow doesn't need it.
    string? CodeVerifier,
    [Required] string RedirectUri
);
