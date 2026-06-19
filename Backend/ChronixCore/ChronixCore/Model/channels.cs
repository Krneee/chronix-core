using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

namespace ChronixCore.Model;

// Serialize as string ("Text"/"Voice") in JSON requests and responses
// instead of the default numeric value, so the API stays readable.
[JsonConverter(typeof(JsonStringEnumConverter))]
public enum ChannelType
{
    Text,
    Voice
}

public class Channels
{
    public int Id { get; set; }
    public int ServerId { get; set; }
    public required string Name { get; set; }
    public ChannelType Type { get; set; }
    public int Position { get; set; }
    public string? Topic { get; set; }
    public bool IsPrivate { get; set; }
    public DateTime CreatedAt { get; set; }

    [ForeignKey("ServerId")]
    public Server Server { get; set; } = null!;
}

public class ChannelPermissionOverride
{
    public int Id { get; set; }
    public int ChannelId { get; set; }
    public int RoleId { get; set; }
    // Bitmask of permissions that are explicitly allowed
    public int Allow { get; set; }
    // Bitmask of permissions that are explicitly denied
    public int Deny { get; set; }

    [ForeignKey("ChannelId")]
    public Channels Channel { get; set; } = null!;

    [ForeignKey("RoleId")]
    public Role Role { get; set; } = null!;
}