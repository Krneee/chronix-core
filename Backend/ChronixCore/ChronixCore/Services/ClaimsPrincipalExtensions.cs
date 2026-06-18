using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

namespace ChronixCore.Services;

public static class ClaimsPrincipalExtensions
{
    // Reads the authenticated user's id from the "sub" claim set in TokenService.
    public static int GetUserId(this ClaimsPrincipal user)
    {
        var sub = user.FindFirstValue(JwtRegisteredClaimNames.Sub);
        return int.Parse(sub!);
    }
}
