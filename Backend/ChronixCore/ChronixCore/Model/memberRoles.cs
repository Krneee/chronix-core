using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

// Junction table assigning a Role to a specific ServerMember.
// Roles marked IsDefault apply to every member implicitly and never need a row here.
public class MemberRole
{
    public int ServerMemberId { get; set; }

    public int RoleId { get; set; }

    public DateTime AssignedAt { get; set; }

    [ForeignKey("ServerMemberId")]
    public ServerMember ServerMember { get; set; } = null!;

    [ForeignKey("RoleId")]
    public Role Role { get; set; } = null!;
}
