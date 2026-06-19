using System.ComponentModel.DataAnnotations.Schema;
using System.Runtime.InteropServices.JavaScript;

namespace ChronixCore.Model;

public class Message
{
    public JSType.BigInt Id { get; set; } // BigInt for higher Volume
    public int ChannelId { get; set; }
    public int AuthorId { get; set; }
    public string Content { get; set; }
    public Boolean IsEdited { get; set; }
    public Boolean IsPinned { get; set; }
    public JSType.BigInt ReplyToId { get; set; } // Answer to another message
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    
    [ForeignKey("ChannelId")]
    public Channels Channel { get; set; }
    
    [ForeignKey("AuthorId")]
    public User Author { get; set; }
}

public class MessageAttachement
{
    public int Id { get; set; }
    public JSType.BigInt MessageId { get; set; }
    public string FileName { get; set; }
    public string FileUrl {  get; set; }
    public int FileSize { get; set; }
    public string MimeType { get; set; }
    
    [ForeignKey("MessageId")]
    public Message Message { get; set; }
    
}

public class MessageReaction
{
    public int Id { get; set; }
    public JSType.BigInt MessageId { get; set; }
    public int UserId { get; set; }
    public string Emoji { get; set; }
    public DateTime CreatedAt { get; set; }
    
    [ForeignKey("UserId")]
    public User User { get; set; }
    
    [ForeignKey("MessageId")]
    public Message Message { get; set; }
}