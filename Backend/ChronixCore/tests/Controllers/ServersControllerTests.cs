using ChronixCore.Controllers;
using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Tests.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace ChronixCore.Tests.Controllers;

public class ServersControllerTests
{
    private ServersController CreateController(MyDbContext db, int userId)
    {
        var controller = new ServersController(db);
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext { User = AuthHelper.CreateUser(userId) }
        };
        return controller;
    }

    private static async Task<MyDbContext> SeedAsync(int ownerId = 1)
    {
        var db = DbHelper.CreateInMemory();
        db.Users.Add(new User
        {
            Id = ownerId, Username = "owner", DisplayName = "Owner",
            Email = "o@o.com", PasswordHash = "x",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();
        return db;
    }

    [Fact]
    public async Task CreateServer_ReturnsCreated_AndOwnerIsMember()
    {
        using var db = await SeedAsync(ownerId: 1);
        var result = await CreateController(db, 1).CreateServer(new CreateServer("My Server", "desc", IsPublic: true));

        var created = Assert.IsType<CreatedAtActionResult>(result);
        var dto = Assert.IsType<ServerDto>(created.Value);
        Assert.Equal("My Server", dto.Name);
        Assert.Single(db.ServerMembers.Where(m => m.ServerId == dto.Id));
    }

    [Fact]
    public async Task UpdateServer_ReturnsOk_WhenOwner()
    {
        using var db = await SeedAsync(ownerId: 1);
        db.Servers.Add(new Server { Id = 1, Name = "Old", OwnerId = 1, CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 1).UpdateServer(1, new UpdateServer("New", null));

        var ok = Assert.IsType<OkObjectResult>(result);
        var dto = Assert.IsType<ServerDto>(ok.Value);
        Assert.Equal("New", dto.Name);
    }

    [Fact]
    public async Task UpdateServer_ReturnsForbid_WhenNotOwner()
    {
        using var db = await SeedAsync(ownerId: 1);
        db.Users.Add(new User { Id = 2, Username = "other", DisplayName = "Other", Email = "x@x.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow });
        db.Servers.Add(new Server { Id = 1, Name = "S", OwnerId = 1, CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 2).UpdateServer(1, new UpdateServer("Hack", null));

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task DeleteServer_ReturnsNoContent_WhenOwner()
    {
        using var db = await SeedAsync(ownerId: 1);
        db.Servers.Add(new Server { Id = 1, Name = "S", OwnerId = 1, CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 1).DeleteServer(1);

        Assert.IsType<NoContentResult>(result);
        Assert.Empty(db.Servers);
    }

    [Fact]
    public async Task JoinServer_ReturnsConflict_WhenAlreadyMember()
    {
        using var db = await SeedAsync(ownerId: 1);
        db.Servers.Add(new Server { Id = 1, Name = "S", OwnerId = 1, IsPublic = true, CreatedAt = DateTime.UtcNow });
        db.ServerMembers.Add(new ServerMember { Id = 1, ServerId = 1, UserId = 1, JoinedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 1).JoinServer(1);

        Assert.IsType<ConflictObjectResult>(result);
    }

    [Fact]
    public async Task JoinServer_ReturnsForbid_WhenPrivate()
    {
        using var db = await SeedAsync(ownerId: 1);
        db.Users.Add(new User { Id = 2, Username = "u", DisplayName = "U", Email = "u@u.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow });
        db.Servers.Add(new Server { Id = 1, Name = "Private", OwnerId = 1, IsPublic = false, CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 2).JoinServer(1);

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task RemoveMember_ReturnsBadRequest_WhenRemovingOwner()
    {
        using var db = await SeedAsync(ownerId: 1);
        db.Servers.Add(new Server { Id = 1, Name = "S", OwnerId = 1, CreatedAt = DateTime.UtcNow });
        db.ServerMembers.Add(new ServerMember { Id = 1, ServerId = 1, UserId = 1, JoinedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 1).RemoveMember(1, 1);

        Assert.IsType<BadRequestObjectResult>(result);
    }
}