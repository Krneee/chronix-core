using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

// Represents a single user's membership in a server.
// The owner is tracked on Server.OwnerId, but every member — including
// the creator — also gets a row here so they show up in the member list.
public class ServerMember
{
    public int Id { get; set; }

    // The server this membership belongs to
    public int ServerId { get; set; }

    // The user who is a member of the server
    public int UserId { get; set; }

    // Optional server-specific display name, overrides the user's DisplayName
    public string? Nickname { get; set; }

    public DateTime JoinedAt { get; set; }

    [ForeignKey("ServerId")]
    public Server Server { get; set; } = null!;

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;
}
