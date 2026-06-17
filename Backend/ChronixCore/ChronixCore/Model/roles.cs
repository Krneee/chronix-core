using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class Role
{
    public int Id { get; set; }

    public int ServerId { get; set; }

    public required string Name { get; set; }

    // Hex colour code displayed next to members with this role, e.g. "#FF5733"
    public required string Color { get; set; }

    // Lower number = higher priority in the role hierarchy
    public int Position { get; set; }

    // When true this role is automatically assigned to every new member
    public bool IsDefault { get; set; }

    public DateTime CreatedAt { get; set; }

    [ForeignKey("ServerId")]
    public Server Server { get; set; } = null!;
}

// Junction table that maps roles to individual permission flags
public class RolePermission
{
    public int RoleId { get; set; }

    // Identifies a specific permission, e.g. "send_messages" or "manage_channels"
    public required string PermissionId { get; set; }

    [ForeignKey("RoleId")]
    public Role Role { get; set; } = null!;
}