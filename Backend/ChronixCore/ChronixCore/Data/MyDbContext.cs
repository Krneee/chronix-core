using ChronixCore.Model;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Data;

public class MyDbContext : DbContext
{
    public MyDbContext(DbContextOptions options) : base(options) { }

    public DbSet<User> Users { get; set; }
    public DbSet<OAuthProvider> OAuthProviders { get; set; }
    public DbSet<Friendship> Friendships { get; set; }
    public DbSet<Server> Servers { get; set; }
    public DbSet<Invite> Invites { get; set; }
    public DbSet<Role> Roles { get; set; }
    public DbSet<RolePermission> RolePermissions { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // RolePermission has no single-column PK; use a composite key instead
        modelBuilder.Entity<RolePermission>()
            .HasKey(rp => new { rp.RoleId, rp.PermissionId });
    }
    
}