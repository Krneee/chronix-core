using ChronixCore.Controllers;
using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Tests.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace ChronixCore.Tests.Controllers;

public class FriendshipControllerTests
{
    private FriendshipController CreateController(MyDbContext db, int userId)
    {
        var controller = new FriendshipController(db);
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext { User = AuthHelper.CreateUser(userId) }
        };
        return controller;
    }

    private static async Task<MyDbContext> SeedUsersAsync()
    {
        var db = DbHelper.CreateInMemory();
        db.Users.AddRange(
            new User { Id = 1, Username = "alice", DisplayName = "Alice", Email = "a@a.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow },
            new User { Id = 2, Username = "bob",   DisplayName = "Bob",   Email = "b@b.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow }
        );
        await db.SaveChangesAsync();
        return db;
    }

    [Fact]
    public async Task SendFriendRequest_ReturnsCreated()
    {
        using var db = await SeedUsersAsync();
        var result = await CreateController(db, 1).SendFriendRequest(new SendFriendRequestDto(2));

        Assert.IsType<ObjectResult>(result);
        Assert.Equal(201, ((ObjectResult)result).StatusCode);
    }

    [Fact]
    public async Task SendFriendRequest_ReturnsBadRequest_ToSelf()
    {
        using var db = await SeedUsersAsync();
        var result = await CreateController(db, 1).SendFriendRequest(new SendFriendRequestDto(1));

        Assert.IsType<BadRequestObjectResult>(result);
    }

    [Fact]
    public async Task SendFriendRequest_ReturnsConflict_WhenDuplicate()
    {
        using var db = await SeedUsersAsync();
        db.Friendships.Add(new Friendship
        {
            SenderId = 1, ReceiverId = 2, Status = FriendshipStatus.Pending,
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 1).SendFriendRequest(new SendFriendRequestDto(2));

        Assert.IsType<ConflictObjectResult>(result);
    }

    [Fact]
    public async Task SendFriendRequestByUsername_ReturnsCreated()
    {
        using var db = await SeedUsersAsync();
        var result = await CreateController(db, 1).SendFriendRequestByUsername(new SendFriendRequestByUsernameDto("bob"));

        Assert.IsType<ObjectResult>(result);
        Assert.Equal(201, ((ObjectResult)result).StatusCode);
    }

    [Fact]
    public async Task SendFriendRequestByUsername_ReturnsNotFound_WhenUserMissing()
    {
        using var db = await SeedUsersAsync();
        var result = await CreateController(db, 1).SendFriendRequestByUsername(new SendFriendRequestByUsernameDto("nobody"));

        Assert.IsType<NotFoundObjectResult>(result);
    }

    [Fact]
    public async Task AcceptFriendRequest_ReturnsOk()
    {
        using var db = await SeedUsersAsync();
        db.Friendships.Add(new Friendship
        {
            Id = 1, SenderId = 1, ReceiverId = 2, Status = FriendshipStatus.Pending,
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        // Receiver (userId=2) accepts
        var result = await CreateController(db, 2).AcceptFriendRequest(1);

        var ok = Assert.IsType<OkObjectResult>(result);
        Assert.NotNull(ok.Value);
    }

    [Fact]
    public async Task AcceptFriendRequest_ReturnsForbid_WhenNotReceiver()
    {
        using var db = await SeedUsersAsync();
        db.Friendships.Add(new Friendship
        {
            Id = 2, SenderId = 1, ReceiverId = 2, Status = FriendshipStatus.Pending,
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        // Sender tries to accept their own request
        var result = await CreateController(db, 1).AcceptFriendRequest(2);

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task RemoveFriendship_ReturnsNoContent()
    {
        using var db = await SeedUsersAsync();
        db.Friendships.Add(new Friendship
        {
            Id = 3, SenderId = 1, ReceiverId = 2, Status = FriendshipStatus.Accepted,
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, 1).RemoveFriendship(3);

        Assert.IsType<NoContentResult>(result);
    }

    [Fact]
    public async Task RemoveFriendship_ReturnsForbid_WhenNotParticipant()
    {
        using var db = await SeedUsersAsync();
        db.Users.Add(new User { Id = 3, Username = "eve", DisplayName = "Eve", Email = "e@e.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow });
        db.Friendships.Add(new Friendship
        {
            Id = 4, SenderId = 1, ReceiverId = 2, Status = FriendshipStatus.Accepted,
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        // userId=3 is not in this friendship
        var result = await CreateController(db, 3).RemoveFriendship(4);

        Assert.IsType<ForbidResult>(result);
    }
}