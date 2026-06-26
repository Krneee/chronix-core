using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ChronixCore.Controllers;

[ApiController]
[Authorize]
[Route("api/voice")]
public class VoiceController(IConfiguration config) : ControllerBase
{
    // Generates short-lived TURN credentials (coturn's "use-auth-secret" scheme)
    // so the shared secret never has to live in the frontend.
    [HttpGet("turn-credentials")]
    public IActionResult GetTurnCredentials()
    {
        var secret = config["Turn:Secret"];
        if (string.IsNullOrEmpty(secret))
            return StatusCode(503, new { error = "TURN not configured" });

        const int ttlSeconds = 3600;

        var username = DateTimeOffset.UtcNow.AddSeconds(ttlSeconds).ToUnixTimeSeconds().ToString();

        using var hmac = new HMACSHA1(Encoding.UTF8.GetBytes(secret));
        var password = Convert.ToBase64String(hmac.ComputeHash(Encoding.UTF8.GetBytes(username)));

        var turnUrl = config["Turn:Url"] ?? "turn:173.249.10.33:3478";

        return Ok(new
        {
            username,
            password,
            ttl = ttlSeconds,
            // Include both UDP (default) and TCP so the browser can fall back to TCP
            // when a mobile carrier blocks UDP 3478, which is common with CGNAT.
            urls = new[] { turnUrl, $"{turnUrl}?transport=tcp" }
        });
    }
}
