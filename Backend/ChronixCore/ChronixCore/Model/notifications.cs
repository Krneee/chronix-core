using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public enum NotificationType
{
    Message,
    FriendRequest,
    FriendRequestAccepted,
    Mention,
    Reaction,
    System
}

public class Notification
{
    public long Id { get; set; }
    public int UserId { get; set; }
    public NotificationType Type { get; set; }
    // ID of the object that triggered this notification (e.g. message ID, friend request ID)
    public long ReferenceId { get; set; }
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; }

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;
}

public class NotificationSettings
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int ServerId { get; set; }
    public bool MuteAll { get; set; }
    public bool MuteMentions { get; set; }
    public bool MuteDirectMessages { get; set; }

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;

    [ForeignKey("ServerId")]
    public Server Server { get; set; } = null!;
}