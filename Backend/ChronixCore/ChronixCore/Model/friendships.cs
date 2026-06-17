using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

// Lifecycle of a friend request
public enum FriendshipStatus
{
    Pending,   // request sent, not yet accepted
    Accepted,  // both users are friends
    Blocked    // one user has blocked the other
}

public class Friendship
{
    public int Id { get; set; }

    // The user who initiated the friend request
    public int SenderId { get; set; }

    // The user who received the friend request
    public int ReceiverId { get; set; }

    public FriendshipStatus Status { get; set; } = FriendshipStatus.Pending;

    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    [ForeignKey("SenderId")]
    public User Sender { get; set; } = null!;

    [ForeignKey("ReceiverId")]
    public User Receiver { get; set; } = null!;
}