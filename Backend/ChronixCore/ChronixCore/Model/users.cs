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

    // Bcrypt / Argon2 hash — never store plain-text passwords
    public required string PasswordHash { get; set; }

    // Optional profile picture URL
    public string? AvatarUrl { get; set; }

    public UserStatus Status { get; set; } = UserStatus.Offline;

    // True once the user has confirmed their e-mail address
    public bool IsVerified { get; set; }

    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}