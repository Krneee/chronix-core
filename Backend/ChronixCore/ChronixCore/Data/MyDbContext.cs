using ChronixCore.Model;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Data;

// Records compare by value, not by reference â€" ideal for read-only API responses
// Never expose PasswordHash â€" only return what the client actually needs
public record UserDto(int Id, string Username, string DisplayName, string? AvatarUrl, UserStatus Status, string? Pronouns = null, string? AboutMe = null, string? Email = null);

public record FriendshipDto(int Id, FriendshipStatus Status, UserDto Friend, DateTime CreatedAt);

public record ServerDto(int Id, string Name, string? Description, string? IconUrl, bool IsPublic, int OwnerId);

// A member of a server, paired with the user info needed to render the member list
public record ServerMemberDto(int Id, int ServerId, string? Nickname, DateTime JoinedAt, UserDto User);

// Only expose which providers are linked â€" never the tokens themselves
public record OAuthProviderDto(int Id, string Provider, DateTime LinkedAt, DateTime TokenExpiresAt);

// Invite link info the client needs to display or share
public record InviteDto(int Id, string Code, int MaxUses, int UsesCount, DateTime ExpiresAt, string CreatorName);

// Direct invite sent to a specific user
public record DirectInviteDto(int Id, int ServerId, string ServerName, string CreatorName, InviteStatus Status, DateTime CreatedAt, DateTime ExpiresAt);

public record RoleDto(int Id, string Name, string Color, int Position, bool IsDefault, DateTime CreatedAt);

// Which permission flags are assigned to a role
public record RolePermissionDto(int RoleId, string PermissionId);

// A user banned from a server, with the info needed to render a ban list
public record ServerBanDto(int Id, int ServerId, int UserId, string Username, string? Reason, DateTime CreatedAt);

public record ChannelDto(int Id, int ServerId, string Name, ChannelType Type, int Position, string? Topic, bool IsPrivate, DateTime CreatedAt);

// AuthorName is included so clients don't need a second request.
// Attachments is an init-property (defaults to empty) so existing constructions
// stay valid; set it via an object initializer where attachments are loaded.
public record MessageDto(long Id, int ChannelId, int AuthorId, string AuthorName, string Content, bool IsEdited, bool IsPinned, long? ReplyToId, DateTime CreatedAt, DateTime UpdatedAt)
{
    public List<MessageAttachmentDto> Attachments { get; init; } = [];
}

public record MessageAttachmentDto(int Id, long MessageId, string FileName, string FileUrl, int FileSize, string MimeType);

public record MessageReactionDto(int Id, long MessageId, int UserId, string Username, string Emoji, DateTime CreatedAt);

public record DirectMessageReactionDto(int Id, long MessageId, int UserId, string Username, string Emoji, DateTime CreatedAt);

public record DirectConversationDto(int Id, bool IsGroup, string? GroupName, string? IconUrl, DateTime CreatedAt, List<UserDto> Members);

public record DirectMessageDto(long Id, int ConversationId, int AuthorId, string AuthorName, string Content, bool IsEdited, long? ReplyToId, DateTime CreatedAt, DateTime UpdatedAt)
{
    public List<DirectMessageAttachmentDto> Attachments { get; init; } = [];
}

public record DirectMessageAttachmentDto(int Id, long MessageId, string FileName, string FileUrl, int FileSize, string MimeType);

public record NotificationDto(long Id, int UserId, NotificationType Type, long ReferenceId, bool IsRead, DateTime CreatedAt);

public record NotificationSettingsDto(int Id, int UserId, int ServerId, bool MuteAll, bool MuteMentions, bool MuteDirectMessages);

public class MyDbContext : DbContext
{
    public MyDbContext(DbContextOptions options) : base(options)
    {
    }

    public DbSet<User> Users { get; set; }
    public DbSet<OAuthProvider> OAuthProviders { get; set; }
    public DbSet<Friendship> Friendships { get; set; }
    public DbSet<Server> Servers { get; set; }
    public DbSet<ServerMember> ServerMembers { get; set; }
    public DbSet<Invite> Invites { get; set; }
    public DbSet<Role> Roles { get; set; }
    public DbSet<RolePermission> RolePermissions { get; set; }
    public DbSet<MemberRole> MemberRoles { get; set; }
    public DbSet<ServerBan> ServerBans { get; set; }
    public DbSet<Channels> Channels { get; set; }
    public DbSet<ChannelPermissionOverride> ChannelPermissionOverrides { get; set; }
    public DbSet<Message> Messages { get; set; }
    public DbSet<MessageAttachment> MessageAttachments { get; set; }
    public DbSet<MessageReaction> MessageReactions { get; set; }
    public DbSet<DirectConversation> DirectConversations { get; set; }
    public DbSet<DirectConversationMember> DirectConversationMembers { get; set; }
    public DbSet<DirectMessage> DirectMessages { get; set; }
    public DbSet<DirectMessageAttachment> DirectMessageAttachments { get; set; }
    public DbSet<DirectMessageReaction> DirectMessageReactions { get; set; }
    public DbSet<Notification> Notifications { get; set; }
    public DbSet<NotificationSettings> NotificationSettings { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // RolePermission has no single-column PK; use a composite key instead
        modelBuilder.Entity<RolePermission>()
            .HasKey(rp => new { rp.RoleId, rp.PermissionId });

        // MemberRole has no single-column PK; use a composite key instead
        modelBuilder.Entity<MemberRole>()
            .HasKey(mr => new { mr.ServerMemberId, mr.RoleId });

        // A user can only have one active ban record per server
        modelBuilder.Entity<ServerBan>()
            .HasIndex(b => new { b.ServerId, b.UserId })
            .IsUnique();

        // DirectConversationMember uses a composite key (no auto-increment ID needed)
        modelBuilder.Entity<DirectConversationMember>()
            .HasKey(m => new { m.ConversationId, m.UserId });

        modelBuilder.Entity<User>()
            .Property(u => u.Status)
            .HasConversion<string>();

        modelBuilder.Entity<Friendship>()
            .Property(f => f.Status)
            .HasConversion<string>();

        modelBuilder.Entity<Channels>()
            .Property(c => c.Type)
            .HasConversion<string>();

        modelBuilder.Entity<Notification>()
            .Property(n => n.Type)
            .HasConversion<string>();

        modelBuilder.Entity<Invite>()
            .Property(i => i.Status)
            .HasConversion<string>();

        // A user can only be a member of any given server once
        modelBuilder.Entity<ServerMember>()
            .HasIndex(m => new { m.ServerId, m.UserId })
            .IsUnique();

        // Every DateTime in this app is written with DateTime.UtcNow, but MySQL
        // has no concept of a timezone-aware timestamp — Pomelo reads every
        // value back with DateTimeKind.Unspecified regardless of what was
        // stored. System.Text.Json only appends the "Z" suffix for
        // DateTimeKind.Utc, so without this, every timestamp serialized to
        // clients is missing "Z" (e.g. "2026-07-02T14:23:00" instead of
        // "...Z"). JS then parses that as LOCAL time instead of UTC, silently
        // shifting every displayed message time by the device's UTC offset —
        // this is why message timestamps in the app were wrong. Forcing
        // Kind=Utc on every read (and leaving writes untouched, since the
        // value is already correct UTC) fixes it at the source for every
        // entity instead of one column at a time.
        var utcConverter = new Microsoft.EntityFrameworkCore.Storage.ValueConversion.ValueConverter<DateTime, DateTime>(
            v => v,
            v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
        var nullableUtcConverter = new Microsoft.EntityFrameworkCore.Storage.ValueConversion.ValueConverter<DateTime?, DateTime?>(
            v => v,
            v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);

        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entityType.GetProperties())
            {
                if (property.ClrType == typeof(DateTime))
                    property.SetValueConverter(utcConverter);
                else if (property.ClrType == typeof(DateTime?))
                    property.SetValueConverter(nullableUtcConverter);
            }
        }
    }


    public Task<UserDto?> GetUserByIdAsync(int id) =>
        Users
            .Where(u => u.Id == id)
            .Select(u => new UserDto(u.Id, u.Username, u.DisplayName, u.AvatarUrl, u.Status, u.Pronouns, u.AboutMe, u.Email))
            .FirstOrDefaultAsync();

    // Returns the full entity â€" needed for password validation during login
    public Task<User?> FindUserByEmailAsync(string email) =>
        Users.FirstOrDefaultAsync(u => u.Email == email);


    // Returns all OAuth providers linked to a user's account
    public Task<List<OAuthProviderDto>> GetLinkedProvidersAsync(int userId) =>
        OAuthProviders
            .Where(o => o.UserId == userId)
            .Select(o => new OAuthProviderDto(o.Id, o.Provider, o.LinkedAt, o.TokenExpiresAt))
            .ToListAsync();

    // Finds a provider entry by provider name + external user ID â€" used during OAuth login
    public Task<OAuthProvider?> FindOAuthProviderAsync(string provider, string providerUserId) =>
        OAuthProviders.FirstOrDefaultAsync(o => o.Provider == provider && o.ProviderUserId == providerUserId);

    // Links an OAuth provider to a user's account, or updates tokens if already linked.
    // Throws InvalidOperationException if the provider account belongs to a different user.
    public async Task<OAuthProviderDto> HandleOAuthCallbackAsync(
        int userId,
        string provider,
        string providerUserId,
        string accessToken,
        string? refreshToken,
        DateTime tokenExpiresAt)
    {
        var existing = await OAuthProviders
            .FirstOrDefaultAsync(o => o.Provider == provider && o.ProviderUserId == providerUserId);

        if (existing != null && existing.UserId != userId)
            throw new InvalidOperationException(
                "This " + provider + " account is already linked to a different user.");

        if (existing != null)
            
        {
            existing.AccessToken = accessToken;
            existing.RefreshToken = refreshToken;
            existing.TokenExpiresAt = tokenExpiresAt;
        }
        else
        {
            existing = new OAuthProvider
            {
                UserId = userId,
                Provider = provider,
                ProviderUserId = providerUserId,
                AccessToken = accessToken,
                RefreshToken = refreshToken,
                TokenExpiresAt = tokenExpiresAt,
                LinkedAt = DateTime.UtcNow
            };
            OAuthProviders.Add(existing);
        }

        await SaveChangesAsync();
        return new OAuthProviderDto(existing.Id, existing.Provider, existing.LinkedAt, existing.TokenExpiresAt);
    }

    // Removes the OAuth provider link. Returns false if no matching record was found.
    public async Task<bool> UnlinkProviderAsync(int userId, int providerId)
    {
        var provider = await OAuthProviders
            .FirstOrDefaultAsync(o => o.Id == providerId && o.UserId == userId);

        if (provider == null)
            return false;

        OAuthProviders.Remove(provider);
        await SaveChangesAsync();
        return true;
    }
    
    public Task<List<FriendshipDto>> GetFriendsAsync(int userId) =>
        Friendships
            .Where(f => (f.SenderId == userId || f.ReceiverId == userId)
                        && f.Status == FriendshipStatus.Accepted)
            .Select(f => new FriendshipDto(
                f.Id,
                f.Status,
                // Return the other person, not the requesting user
                f.SenderId == userId
                    ? new UserDto(f.Receiver.Id, f.Receiver.Username, f.Receiver.DisplayName, f.Receiver.AvatarUrl, f.Receiver.Status)
                    : new UserDto(f.Sender.Id, f.Sender.Username, f.Sender.DisplayName, f.Sender.AvatarUrl, f.Sender.Status),
                f.CreatedAt
            ))
            .ToListAsync();

    // Returns all pending incoming requests for a user
    public Task<List<FriendshipDto>> GetPendingRequestsAsync(int userId) =>
        Friendships
            .Where(f => f.ReceiverId == userId && f.Status == FriendshipStatus.Pending)
            .Select(f => new FriendshipDto(
                f.Id,
                f.Status,
                new UserDto(f.Sender.Id, f.Sender.Username, f.Sender.DisplayName, f.Sender.AvatarUrl, f.Sender.Status),
                f.CreatedAt
            ))
            .ToListAsync();

    public Task<User?> FindUserByUsernameAsync(string username) =>
        Users.FirstOrDefaultAsync(u => u.Username == username);


    public Task<List<ServerDto>> GetPublicServersAsync() =>
        Servers
            .Where(s => s.IsPublic)
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic, s.OwnerId))
            .ToListAsync();

    public Task<List<ServerDto>> GetServersByOwnerAsync(int ownerId) =>
        Servers
            .Where(s => s.OwnerId == ownerId)
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic, s.OwnerId))
            .ToListAsync();

    public Task<ServerDto?> GetServerByIdAsync(int id) =>
        Servers
            .Where(s => s.Id == id)
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic, s.OwnerId))
            .FirstOrDefaultAsync();
    
    // Returns all members of a server, ordered by when they joined
    public Task<List<ServerMemberDto>> GetServerMembersAsync(int serverId) =>
        ServerMembers
            .Where(m => m.ServerId == serverId)
            .OrderBy(m => m.JoinedAt)
            .Select(m => new ServerMemberDto(
                m.Id,
                m.ServerId,
                m.Nickname,
                m.JoinedAt,
                new UserDto(m.User.Id, m.User.Username, m.User.DisplayName, m.User.AvatarUrl, m.User.Status)
            ))
            .ToListAsync();

    // Returns all servers a user belongs to
    public Task<List<ServerDto>> GetServersByMemberAsync(int userId) =>
        ServerMembers
            .Where(m => m.UserId == userId)
            .Select(m => new ServerDto(m.Server.Id, m.Server.Name, m.Server.Description, m.Server.IconUrl,
                m.Server.IsPublic, m.Server.OwnerId))
            .ToListAsync();

    // True if the user is already a member of the server
    public Task<bool> IsServerMemberAsync(int serverId, int userId) =>
        ServerMembers.AnyAsync(m => m.ServerId == serverId && m.UserId == userId);


    // Returns all active (not expired, not fully used) invites for a server
    public Task<List<InviteDto>> GetActiveInvitesAsync(int serverId) =>
        Invites
            .Where(i => i.ServerId == serverId
                        && i.ExpiresAt > DateTime.UtcNow
                        && (i.MaxUses == 0 || i.UsesCount < i.MaxUses))
            .Select(i => new InviteDto(i.Id, i.Code, i.MaxUses, i.UsesCount, i.ExpiresAt, i.Creator.Username))
            .ToListAsync();

    // Looks up an invite by its short code â€" used when someone clicks an invite link
    public Task<Invite?> FindInviteByCodeAsync(string code) =>
        Invites.FirstOrDefaultAsync(i => i.Code == code);

    // Returns all pending direct invites received by a user
    public Task<List<DirectInviteDto>> GetReceivedInvitesAsync(int userId) =>
        Invites
            .Where(i => i.TargetUserId == userId && i.Status == InviteStatus.Pending && i.ExpiresAt > DateTime.UtcNow)
            .Select(i => new DirectInviteDto(i.Id, i.ServerId, i.Server.Name, i.Creator.Username, i.Status, i.CreatedAt, i.ExpiresAt))
            .ToListAsync();


    // Returns all roles for a server, ordered by hierarchy position
    public Task<List<RoleDto>> GetRolesByServerAsync(int serverId) =>
        Roles
            .Where(r => r.ServerId == serverId)
            .OrderBy(r => r.Position)
            .Select(r => new RoleDto(r.Id, r.Name, r.Color, r.Position, r.IsDefault, r.CreatedAt))
            .ToListAsync();

    // Returns all permission flags assigned to a specific role
    public Task<List<RolePermissionDto>> GetPermissionsByRoleAsync(int roleId) =>
        RolePermissions
            .Where(rp => rp.RoleId == roleId)
            .Select(rp => new RolePermissionDto(rp.RoleId, rp.PermissionId))
            .ToListAsync();

    public async Task<RoleDto> GetRoleByIdAsync(int id)
    {
        var role = await Roles
            .Where(r => r.Id == id)
            .Select(r => new RoleDto(r.Id, r.Name, r.Color, r.Position, r.IsDefault, r.CreatedAt))
            .FirstOrDefaultAsync();

        if (role == null)
            throw new InvalidOperationException($"Role with ID {id} not found.");

        return role;
    }


    // Returns all channels for a server, ordered by position
    public Task<List<ChannelDto>> GetChannelsByServerAsync(int serverId) =>
        Channels
            .Where(c => c.ServerId == serverId)
            .OrderBy(c => c.Position)
            .Select(c => new ChannelDto(c.Id, c.ServerId, c.Name, c.Type, c.Position, c.Topic, c.IsPrivate, c.CreatedAt))
            .ToListAsync();

    public Task<ChannelDto?> GetChannelByIdAsync(int id) =>
        Channels
            .Where(c => c.Id == id)
            .Select(c => new ChannelDto(c.Id, c.ServerId, c.Name, c.Type, c.Position, c.Topic, c.IsPrivate, c.CreatedAt))
            .FirstOrDefaultAsync();


    // Returns the latest messages in a channel, newest first â€" use limit for pagination
    public Task<List<MessageDto>> GetMessagesByChannelAsync(int channelId, int limit = 50) =>
        Messages
            .Where(m => m.ChannelId == channelId)
            .OrderByDescending(m => m.CreatedAt)
            .Take(limit)
            .Select(m => new MessageDto(m.Id, m.ChannelId, m.AuthorId, m.Author.DisplayName, m.Content, m.IsEdited, m.IsPinned, m.ReplyToId, m.CreatedAt, m.UpdatedAt))
            .ToListAsync();

    public Task<List<MessageAttachmentDto>> GetAttachmentsByMessageAsync(long messageId) =>
        MessageAttachments
            .Where(a => a.MessageId == messageId)
            .Select(a => new MessageAttachmentDto(a.Id, a.MessageId, a.FileName, a.FileUrl, a.FileSize, a.MimeType))
            .ToListAsync();

    public Task<List<MessageReactionDto>> GetReactionsByMessageAsync(long messageId) =>
        MessageReactions
            .Where(r => r.MessageId == messageId)
            .Select(r => new MessageReactionDto(r.Id, r.MessageId, r.UserId, r.User.DisplayName, r.Emoji, r.CreatedAt))
            .ToListAsync();


    // Returns all conversations a user is a member of, newest first
    public Task<List<DirectConversationDto>> GetConversationsByUserAsync(int userId) =>
        DirectConversations
            .Where(c => c.Members.Any(m => m.UserId == userId))
            .OrderByDescending(c => c.CreatedAt)
            .Select(c => new DirectConversationDto(
                c.Id, c.IsGroup, c.GroupName, c.IconUrl, c.CreatedAt,
                c.Members.Select(m => new UserDto(m.User.Id, m.User.Username, m.User.DisplayName, m.User.AvatarUrl, m.User.Status)).ToList()))
            .ToListAsync();

    // Returns the latest messages in a DM conversation, newest first
    public Task<List<DirectMessageDto>> GetDirectMessagesByConversationAsync(int conversationId, int limit = 50) =>
        DirectMessages
            .Where(m => m.ConversationId == conversationId)
            .OrderByDescending(m => m.CreatedAt)
            .Take(limit)
            .Select(m => new DirectMessageDto(m.Id, m.ConversationId, m.AuthorId, m.Author.DisplayName, m.Content, m.IsEdited, m.ReplyToId, m.CreatedAt, m.UpdatedAt))
            .ToListAsync();

    // Returns all unread notifications for a user, newest first
    public Task<List<NotificationDto>> GetUnreadNotificationsAsync(int userId) =>
        Notifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .OrderByDescending(n => n.CreatedAt)
            .Select(n => new NotificationDto(n.Id, n.UserId, n.Type, n.ReferenceId, n.IsRead, n.CreatedAt))
            .ToListAsync();

    public Task<NotificationSettingsDto?> GetNotificationSettingsAsync(int userId, int serverId) =>
        NotificationSettings
            .Where(s => s.UserId == userId && s.ServerId == serverId)
            .Select(s => new NotificationSettingsDto(s.Id, s.UserId, s.ServerId, s.MuteAll, s.MuteMentions, s.MuteDirectMessages))
            .FirstOrDefaultAsync();

    // ── Roles / permissions ──────────────────────────────────────────────────

    // Every permission id granted to a member: from roles explicitly assigned to
    // them plus every role marked IsDefault on that server (which applies to all
    // members implicitly, with no MemberRole row needed).
    public async Task<HashSet<string>> GetEffectivePermissionIdsAsync(int serverId, int userId)
    {
        var server = await Servers.FindAsync(serverId);
        if (server is null) return [];

        // The owner implicitly holds every permission
        if (server.OwnerId == userId) return Permissions.All.ToHashSet();

        var member = await ServerMembers.FirstOrDefaultAsync(m => m.ServerId == serverId && m.UserId == userId);
        if (member is null) return [];

        var assignedRoleIds = await MemberRoles
            .Where(mr => mr.ServerMemberId == member.Id)
            .Select(mr => mr.RoleId)
            .ToListAsync();

        var defaultRoleIds = await Roles
            .Where(r => r.ServerId == serverId && r.IsDefault)
            .Select(r => r.Id)
            .ToListAsync();

        var roleIds = assignedRoleIds.Union(defaultRoleIds).ToList();

        var permissionIds = await RolePermissions
            .Where(rp => roleIds.Contains(rp.RoleId))
            .Select(rp => rp.PermissionId)
            .ToListAsync();

        var result = permissionIds.ToHashSet();
        // "administrator" implies every other permission
        if (result.Contains(Permissions.Administrator))
            result = Permissions.All.ToHashSet();

        return result;
    }

    // True if the user is the server owner or holds the given permission via
    // an assigned or default role (directly, or through "administrator").
    public async Task<bool> HasPermissionAsync(int serverId, int userId, string permission)
    {
        var permissionIds = await GetEffectivePermissionIdsAsync(serverId, userId);
        return permissionIds.Contains(permission);
    }

    public Task<bool> IsBannedAsync(int serverId, int userId) =>
        ServerBans.AnyAsync(b => b.ServerId == serverId && b.UserId == userId);

    // Returns all bans for a server, newest first
    public Task<List<ServerBanDto>> GetBansByServerAsync(int serverId) =>
        ServerBans
            .Where(b => b.ServerId == serverId)
            .OrderByDescending(b => b.CreatedAt)
            .Select(b => new ServerBanDto(b.Id, b.ServerId, b.UserId, b.User.Username, b.Reason, b.CreatedAt))
            .ToListAsync();
}
