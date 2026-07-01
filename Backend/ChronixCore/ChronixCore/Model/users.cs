namespace ChronixCore.Model;

// Represents the online presence state of a user
public enum UserStatus
{
    Offline,
    Online,
    Idle,
    DoNotDisturb
}

public class User
{
    public int Id { get; set; }

    // Unique handle used for login and mentions
    public required string Username { get; set; }

    // Display name shown in the UI (can differ from Username)
    public required string DisplayName { get; set; }

    public required string Email { get; set; }

    // Bcrypt / Argon2 hash — never store plain-text passwords.
    // Null for accounts created via an OAuth provider (Google/Microsoft) that
    // never set a local password.
    public string? PasswordHash { get; set; }

    // Optional profile picture URL
    public string? AvatarUrl { get; set; }

    // Optional pronouns shown on the user's profile (e.g. "she/her")
    public string? Pronouns { get; set; }

    // Optional free-text bio shown on the user's profile
    public string? AboutMe { get; set; }

    public UserStatus Status { get; set; } = UserStatus.Offline;

    // True once the user has confirmed their e-mail address
    public bool IsVerified { get; set; }

    // True while the user has disabled (deactivated) their own account.
    // Disabled accounts can't log in until the account is re-enabled.
    public bool IsDisabled { get; set; }

    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}