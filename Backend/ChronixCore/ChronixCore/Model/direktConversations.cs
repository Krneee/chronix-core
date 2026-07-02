using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class DirectConversation
{
    public int Id { get; set; }
    public bool IsGroup { get; set; }
    // Only set when IsGroup is true
    public string? GroupName { get; set; }
    // Only set when IsGroup is true — a data: URL, same storage pattern as Server.IconUrl
    public string? IconUrl { get; set; }
    public DateTime CreatedAt { get; set; }

    public ICollection<DirectConversationMember> Members { get; set; } = [];
}

public class DirectConversationMember
{
    public int ConversationId { get; set; }
    public int UserId { get; set; }
    public DateTime JoinedAt { get; set; }

    [ForeignKey("ConversationId")]
    public DirectConversation Conversation { get; set; } = null!;

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;
}

public class DirectMessage
{
    public long Id { get; set; }
    public int ConversationId { get; set; }
    public int AuthorId { get; set; }
    public required string Content { get; set; }
    public bool IsEdited { get; set; }
    // Null when this message is not a reply
    public long? ReplyToId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    [ForeignKey("ConversationId")]
    public DirectConversation Conversation { get; set; } = null!;

    [ForeignKey("ReplyToId")]
    public DirectMessage? ReplyTo { get; set; }

    [ForeignKey("AuthorId")]
    public User Author { get; set; } = null!;

    public ICollection<DirectMessageAttachment> Attachments { get; set; } = [];
}

public class DirectMessageAttachment
{
    public int Id { get; set; }
    public long MessageId { get; set; }
    public required string FileName { get; set; }
    public required string FileUrl { get; set; }
    public int FileSize { get; set; }
    public required string MimeType { get; set; }

    [ForeignKey("MessageId")]
    public DirectMessage Message { get; set; } = null!;
}

public class DirectMessageReaction
{
    public int Id { get; set; }
    public long MessageId { get; set; }
    public int UserId { get; set; }
    public required string Emoji { get; set; }
    public DateTime CreatedAt { get; set; }

    [ForeignKey("UserId")]
    public User User { get; set; } = null!;

    [ForeignKey("MessageId")]
    public DirectMessage Message { get; set; } = null!;
}