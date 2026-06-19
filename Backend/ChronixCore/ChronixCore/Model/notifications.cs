using System.ComponentModel.DataAnnotations.Schema;
using System.Runtime.InteropServices.JavaScript;

namespace ChronixCore.Model;

public enum NotificationType
{
    // Nachrichten
    MESSAGE,

    // Freundschaften
    FRIEND_REQUEST,
    FRIEND_REQUEST_ACCEPTED,

    // Interaktionen
    MENTION,
    REACTION,

    // System
    SYSTEM
}

public class Notifications
{
    public JSType.BigInt Id { get; set; }
    public int UserId { get; set; }
    public NotificationType Type { get; set; }
    public JSType.BigInt ReferenceId { get; set; } // Reference to the object that triggered the notification (e.g., message ID, friend request ID)
    public Boolean IsRead { get; set; }
    public DateTime CreatedAt { get; set; }
    
    [ForeignKey("UserId")]
    public User User { get; set; }
}

public class NotificationsSettings
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int ServerId { get; set; }
    public Boolean MuteAll { get; set; }
    public Boolean MuteMentions { get; set; }
    public Boolean MuteDirectMessages { get; set; }
    
    [ForeignKey("UserId")]
    public User User { get; set; }
    
    [ForeignKey("ServerId")]
    public Server Server { get; set; }
}