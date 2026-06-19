using ChronixCore.Model;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Data;

// Record is a special type used to store data.
// Unlike a regular class, records compare objects by their values instead of their memory reference.
// ── DTOs — defined here, no separate files needed ─────────────────────────────

// Never expose PasswordHash — only return what the client actually needs
public record UserDto(int Id, string Username, string DisplayName, string? AvatarUrl, UserStatus Status);

public record FriendshipDto(int Id, FriendshipStatus Status, UserDto Friend, DateTime CreatedAt);

public record ServerDto(int Id, string Name, string? Description, string? IconUrl, bool IsPublic);

// A member of a server, paired with the user info needed to render the member list
public record ServerMemberDto(int Id, int ServerId, string? Nickname, DateTime JoinedAt, UserDto User);

// Only expose which providers are linked — never the tokens themselves
public record OAuthProviderDto(int Id, string Provider, DateTime LinkedAt, DateTime TokenExpiresAt);

// Invite link info the client needs to display or share
public record InviteDto(int Id, string Code, int MaxUses, int UsesCount, DateTime ExpiresAt, string CreatorName);

public record RoleDto(int Id, string Name, string Color, int Position, bool IsDefault, DateTime CreatedAt);

// Which permission flags are assigned to a role
public record RolePermissionDto(int RoleId, string PermissionId);

// ─────────────────────────────────────────────────────────────────────────────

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

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // RolePermission has no single-column PK; use a composite key instead
        modelBuilder.Entity<RolePermission>()
            .HasKey(rp => new { rp.RoleId, rp.PermissionId });

        modelBuilder.Entity<User>()
            .Property(u => u.Status)
            .HasConversion<string>();

        modelBuilder.Entity<Friendship>()
            .Property(f => f.Status)
            .HasConversion<string>();

        // A user can only be a member of any given server once
        modelBuilder.Entity<ServerMember>()
            .HasIndex(m => new { m.ServerId, m.UserId })
            .IsUnique();
    }

    // ── User ──────────────────────────────────────────────────────────────────

    public Task<UserDto?> GetUserByIdAsync(int id) =>
        Users
            .Where(u => u.Id == id)
            .Select(u => new UserDto(u.Id, u.Username, u.DisplayName, u.AvatarUrl, u.Status))
            .FirstOrDefaultAsync();

    // Returns the full entity — needed for password validation during login
    public Task<User?> FindUserByEmailAsync(string email) =>
        Users.FirstOrDefaultAsync(u => u.Email == email);

    // ── OAuthProvider ─────────────────────────────────────────────────────────

    // Returns all OAuth providers linked to a user's account
    public Task<List<OAuthProviderDto>> GetLinkedProvidersAsync(int userId) =>
        OAuthProviders
            .Where(o => o.UserId == userId)
            .Select(o => new OAuthProviderDto(o.Id, o.Provider, o.LinkedAt, o.TokenExpiresAt))
            .ToListAsync();

    // Finds a provider entry by provider name + external user ID — used during OAuth login
    public Task<OAuthProvider?> FindOAuthProviderAsync(string provider, string providerUserId) =>
        OAuthProviders.FirstOrDefaultAsync(o => o.Provider == provider && o.ProviderUserId == providerUserId);

    // ── Friendship ────────────────────────────────────────────────────────────

    public Task<List<FriendshipDto>> GetFriendsAsync(int userId) =>
        Friendships
            .Where(f => (f.SenderId == userId || f.ReceiverId == userId)
                        && f.Status == FriendshipStatus.Accepted)
            .Select(f => new FriendshipDto(
                f.Id,
                f.Status,
                // Return the other person, not the requesting user
                f.SenderId == userId
                    ? new UserDto(f.Receiver.Id, f.Receiver.Username, f.Receiver.DisplayName, f.Receiver.AvatarUrl,
                        f.Receiver.Status)
                    : new UserDto(f.Sender.Id, f.Sender.Username, f.Sender.DisplayName, f.Sender.AvatarUrl,
                        f.Sender.Status),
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

    // ── Server ────────────────────────────────────────────────────────────────

    public Task<List<ServerDto>> GetPublicServersAsync() =>
        Servers
            .Where(s => s.IsPublic)
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic))
            .ToListAsync();

    public Task<List<ServerDto>> GetServersByOwnerAsync(int ownerId) =>
        Servers
            .Where(s => s.OwnerId == ownerId)
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic))
            .ToListAsync();
    
    public Task<ServerDto?> GetServerByIdAsync(int id) =>
        Servers
            .Where(s => s.Id == id)
            .Select(s => new ServerDto(s.Id, s.Name, s.Description, s.IconUrl, s.IsPublic))
            .FirstOrDefaultAsync();

    // ── ServerMember ──────────────────────────────────────────────────────────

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
                m.Server.IsPublic))
            .ToListAsync();

    // True if the user is already a member of the server
    public Task<bool> IsServerMemberAsync(int serverId, int userId) =>
        ServerMembers.AnyAsync(m => m.ServerId == serverId && m.UserId == userId);

    // ── Invite ────────────────────────────────────────────────────────────────

    // Returns all active (not expired, not fully used) invites for a server
    public Task<List<InviteDto>> GetActiveInvitesAsync(int serverId) =>
        Invites
            .Where(i => i.ServerId == serverId
                        && i.ExpiresAt > DateTime.UtcNow
                        && (i.MaxUses == 0 || i.UsesCount < i.MaxUses))
            .Select(i => new InviteDto(i.Id, i.Code, i.MaxUses, i.UsesCount, i.ExpiresAt, i.Creator.Username))
            .ToListAsync();

    // Looks up an invite by its short code — used when someone clicks an invite link
    public Task<Invite?> FindInviteByCodeAsync(string code) =>
        Invites.FirstOrDefaultAsync(i => i.Code == code);

    // ── Role ──────────────────────────────────────────────────────────────────

    // Returns all roles for a server, ordered by hierarchy position
    public Task<List<RoleDto>> GetRolesByServerAsync(int serverId) =>
        Roles
            .Where(r => r.ServerId == serverId)
            .OrderBy(r => r.Position)
            .Select(r => new RoleDto(r.Id, r.Name, r.Color, r.Position, r.IsDefault, r.CreatedAt))
            .ToListAsync();

    // ── RolePermission ────────────────────────────────────────────────────────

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
        {
            throw new InvalidOperationException($"Role with ID {id} not found.");
        }

        return role;
    }
}