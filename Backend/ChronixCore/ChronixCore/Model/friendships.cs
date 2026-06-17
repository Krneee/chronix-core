using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class friendships
{
    public int id  { get; set; }
    public int senderId { get; set; }
    public int receiverId { get; set; }
    public Enum status { get; set; }
    public DateTime createdAt { get; set; }
    public DateTime updatedAt { get; set; }
    
    [ForeignKey("senderId")]
    public users sender { get; set; }
    
    [ForeignKey("receiverId")]
    public users receiver { get; set; }
    
    
}