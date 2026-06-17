using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class Invite
{
    public int Id { get; set; }

    // The server this invite grants access to
    public int ServerId { get; set; }

    // The user who generated this invite link
    public int CreatorId { get; set; }

    // Unique short code that forms the invite URL, e.g. "aB3xZ9"
    public required string Code { get; set; }

    // 0 means unlimited uses
    public int MaxUses { get; set; }

    // Incremented each time someone joins using this code
    public int UsesCount { get; set; }

    public DateTime CreatedAt { get; set; }

    // After this point the invite link is no longer valid
    public DateTime ExpiresAt { get; set; }

    [ForeignKey("ServerId")]
    public Server Server { get; set; } = null!;

    [ForeignKey("CreatorId")]
    public User Creator { get; set; } = null!;
}