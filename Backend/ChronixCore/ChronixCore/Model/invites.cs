using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class invites
{
    public int id { get; set; }
    public int senderId { get; set; }
    public int creatorId { get; set; }
    public string code { get; set; }
    public int maxUses { get; set; }
    public int usesCount { get; set; }
    public DateTime createdAt { get; set; }
    public DateTime ExpiresAt { get; set; }

    [ForeignKey("senderId")] public users sender { get; set; }

    [ForeignKey("creatorId")] public users creator { get; set; }
}