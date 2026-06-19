using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class Server
{
    public int Id { get; set; }

    // The user who owns and administrates this server
    public int OwnerId { get; set; }

    public required string Name { get; set; }

    // Optional short text shown on the server's profile
    public string? Description { get; set; }

    // Optional URL for the server's icon image
    public string? IconUrl { get; set; }

    // When true the server can be found via public discovery
    public bool IsPublic { get; set; }

    public DateTime CreatedAt { get; set; }

    [ForeignKey("OwnerId")]
    public User Owner { get; set; } = null!;

    // All members of this server, including the owner
    public ICollection<ServerMember> Members { get; set; } = new List<ServerMember>();
}