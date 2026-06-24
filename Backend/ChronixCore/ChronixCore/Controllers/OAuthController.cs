using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using ChronixCore.Data;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/oauth")]
[Authorize]
public class OAuthProviderController : ControllerBase
{
    private readonly MyDbContext _dbContext;

    public OAuthProviderController(MyDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    // GET /api/oauth/linked
    // Returns the providers linked to the currently authenticated user.
    [HttpGet("linked")]
    public async Task<IActionResult> GetLinkedProviders()
    {
        var userId = GetCurrentUserId();
        var providers = await _dbContext.GetLinkedProvidersAsync(userId);
        return Ok(providers);
    }

    // POST /api/oauth/callback
    // Called by your OAuth callback handling after the provider redirects back
    // and you've already exchanged the code for tokens.
    [HttpPost("callback")]
    public async Task<IActionResult> HandleCallback([FromBody] OAuthCallbackRequest request)
    {
        var userId = GetCurrentUserId();

        try
        {
            var result = await _dbContext.HandleOAuthCallbackAsync(
                userId,
                request.Provider,
                request.ProviderUserId,
                request.AccessToken,
                request.RefreshToken,
                request.TokenExpiresAt);

            return Ok(result);
        }
        catch (InvalidOperationException ex)
        {
            // e.g. provider account already linked to a different user
            return Conflict(new { message = ex.Message });
        }
    }

    // DELETE /api/oauth/{id}
    // Unlinks a provider from the current user's account.
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Unlink(int id)
    {
        var userId = GetCurrentUserId();
        var success = await _dbContext.UnlinkProviderAsync(userId, id);

        if (!success)
            return NotFound();

        return NoContent();
    }

    // Reads the user ID from the auth claims set during login (JWT / cookie auth).
    private int GetCurrentUserId()
    {
        var claim = User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        if (claim == null || !int.TryParse(claim, out var userId))
            throw new UnauthorizedAccessException("No valid user ID found in the authentication token.");

        return userId;
    }
}

// Body sent once your callback endpoint has already exchanged the auth code for tokens.
public record OAuthCallbackRequest(
    string Provider,
    string ProviderUserId,
    string AccessToken,
    string? RefreshToken,
    DateTime TokenExpiresAt);