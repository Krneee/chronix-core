using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class OAuthProvider
{
    public int Id { get; set; }

    public int UserId { get; set; }

    // Name of the OAuth provider, e.g. "google" or "discord"
    public required string Provider { get; set; }

    // The user's ID as returned by the external provider
    public required string ProviderUserId { get; set; }

    public required string AccessToken { get; set; }

    // Null for providers that do not issue refresh tokens
    public string? RefreshToken { get; set; }

    public DateTime TokenExpiresAt { get; set; }

    // When this provider was linked to the account
    public DateTime LinkedAt { get; set; }

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;
}