using System.ComponentModel.DataAnnotations.Schema;
using System.Runtime.InteropServices.JavaScript;

namespace ChronixCore.Model;

public class DirectConversations
{
    public int Id { get; set; }
    public Boolean IsGroup { get; set; }
    public string GroupName { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class DirectConversationMembers
{
    public int ConversationId { get; set; }
    public int UserId { get; set; }
    public DateTime JoinedAt { get; set; }
    
    [ForeignKey("ConversationId")]
    public DirectConversations Conversation { get; set; }
    
    [ForeignKey("UserId")]
    public User User { get; set; }
}

public class DirectMessages
{
    public JSType.BigInt Id { get; set; } // BigInt for higher Volume
    public int ConversationId { get; set; }
    public int AuthorId { get; set; }
    public string Content { get; set; }
    public Boolean IsEdited { get; set; }
    public JSType.BigInt ReplyToId { get; set; } // Answer to another message
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    
    
    [ForeignKey("ConversationId")]
    public DirectConversations Conversation { get; set; }
    
    [ForeignKey("ReplyToId")]
    public DirectMessages ReplyTo { get; set; }
    
    [ForeignKey("AuthorId")]
    public User Author { get; set; }
}