using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

// A user banned from a server. Presence of a row blocks rejoining via
// public join, invite link, or direct invite until the ban is lifted.
public class ServerBan
{
    public int Id { get; set; }

    public int ServerId { get; set; }

    public int UserId { get; set; }

    // Who issued the ban
    public int BannedById { get; set; }

    public string? Reason { get; set; }

    public DateTime CreatedAt { get; set; }

    [ForeignKey("ServerId")]
    public Server Server { get; set; } = null!;

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;
}
