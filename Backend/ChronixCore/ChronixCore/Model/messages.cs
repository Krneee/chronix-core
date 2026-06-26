using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class Message
{
    public long Id { get; set; }
    public int ChannelId { get; set; }
    public int AuthorId { get; set; }
    public required string Content { get; set; }
    public bool IsEdited { get; set; }
    public bool IsPinned { get; set; }
    // Null when this message is not a reply
    public long? ReplyToId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    [ForeignKey("ChannelId")]
    public Channels Channel { get; set; } = null!;

    [ForeignKey("AuthorId")]
    public User Author { get; set; } = null!;

    public ICollection<MessageAttachment> Attachments { get; set; } = [];
}

public class MessageAttachment
{
    public int Id { get; set; }
    public long MessageId { get; set; }
    public required string FileName { get; set; }
    public required string FileUrl { get; set; }
    public int FileSize { get; set; }
    public required string MimeType { get; set; }

    [ForeignKey("MessageId")]
    public Message Message { get; set; } = null!;
}

public class MessageReaction
{
    public int Id { get; set; }
    public long MessageId { get; set; }
    public int UserId { get; set; }
    public required string Emoji { get; set; }
    public DateTime CreatedAt { get; set; }

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;

    [ForeignKey("MessageId")]
    public Message Message { get; set; } = null!;
}