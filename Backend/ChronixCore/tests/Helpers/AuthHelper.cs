using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;

namespace ChronixCore.Tests.Helpers;

public static class AuthHelper
{
    public static ClaimsPrincipal CreateUser(int userId)
    {
        var claims = new[] { new Claim(JwtRegisteredClaimNames.Sub, userId.ToString()) };
        var identity = new ClaimsIdentity(claims, "Test");
        return new ClaimsPrincipal(identity);
    }
}