using ChronixCore.Controllers;
using ChronixCore.Data;
using ChronixCore.Hubs;
using ChronixCore.Model;
using ChronixCore.Tests.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Moq;

namespace ChronixCore.Tests.Controllers;

public class DirectMessagesControllerTests
{
    private readonly Mock<IHubContext<ChatHub>> _hub = new();
    private readonly Mock<IHubClients> _hubClients = new();
    private readonly Mock<IClientProxy> _clientProxy = new();

    public DirectMessagesControllerTests()
    {
        _hub.Setup(h => h.Clients).Returns(_hubClients.Object);
        _hubClients.Setup(c => c.Group(It.IsAny<string>())).Returns(_clientProxy.Object);
        _clientProxy
            .Setup(p => p.SendCoreAsync(It.IsAny<string>(), It.IsAny<object[]>(), default))
            .Returns(Task.CompletedTask);
    }

    private DirectMessagesController CreateController(MyDbContext db, int userId = 1)
    {
        var controller = new DirectMessagesController(db, _hub.Object);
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
            new User { Id = 2, Username = "bob", DisplayName = "Bob", Email = "b@b.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow },
            new User { Id = 3, Username = "carol", DisplayName = "Carol", Email = "c@c.com", PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow }
        );
        await db.SaveChangesAsync();

        return db;
    }

    // Seeds a 1:1 conversation between user 1 (alice) and user 2 (bob)
    private static async Task<(MyDbContext db, DirectConversation conversation)> SeedConversationAsync()
    {
        var db = await SeedUsersAsync();
        var now = DateTime.UtcNow;

        var conversation = new DirectConversation
        {
            IsGroup = false,
            CreatedAt = now,
            Members =
            {
                new DirectConversationMember { UserId = 1, JoinedAt = now },
                new DirectConversationMember { UserId = 2, JoinedAt = now }
            }
        };
        db.DirectConversations.Add(conversation);
        await db.SaveChangesAsync();

        return (db, conversation);
    }

    // ── GetConversations ───────────────────────────────────────────────────────

    [Fact]
    public async Task GetConversations_ReturnsOk_WithMembers()
    {
        var (db, conversation) = await SeedConversationAsync();

        var result = await CreateController(db, userId: 1).GetConversations();

        var ok = Assert.IsType<OkObjectResult>(result);
        var list = Assert.IsAssignableFrom<IEnumerable<DirectConversationDto>>(ok.Value).ToList();
        var dto = Assert.Single(list);
        Assert.Equal(conversation.Id, dto.Id);
        Assert.Equal(2, dto.Members.Count);
        Assert.Contains(dto.Members, m => m.Id == 1);
        Assert.Contains(dto.Members, m => m.Id == 2);
    }

    [Fact]
    public async Task GetConversations_ExcludesConversations_UserIsNotPartOf()
    {
        var (db, _) = await SeedConversationAsync();

        var result = await CreateController(db, userId: 3).GetConversations();

        var ok = Assert.IsType<OkObjectResult>(result);
        var list = Assert.IsAssignableFrom<IEnumerable<DirectConversationDto>>(ok.Value);
        Assert.Empty(list);
    }

    // ── CreateConversation (1:1) ───────────────────────────────────────────────

    [Fact]
    public async Task CreateConversation_Direct_CreatesNew_WhenNoneExists()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(2, false, null, null));

        var created = Assert.IsType<CreatedAtActionResult>(result);
        var dto = Assert.IsType<DirectConversationDto>(created.Value);
        Assert.False(dto.IsGroup);
        Assert.Equal(2, dto.Members.Count);
        Assert.Single(await db.DirectConversations.ToListAsync());
    }

    [Fact]
    public async Task CreateConversation_Direct_ReturnsExisting_WhenAlreadyExists()
    {
        var (db, conversation) = await SeedConversationAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(2, false, null, null));

        var ok = Assert.IsType<OkObjectResult>(result);
        var dto = Assert.IsType<DirectConversationDto>(ok.Value);
        Assert.Equal(conversation.Id, dto.Id);
        Assert.Single(await db.DirectConversations.ToListAsync());
    }

    [Fact]
    public async Task CreateConversation_Direct_ReturnsBadRequest_WhenRecipientMissing()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(null, false, null, null));

        Assert.IsType<BadRequestObjectResult>(result);
    }

    [Fact]
    public async Task CreateConversation_Direct_ReturnsBadRequest_WhenTargetingSelf()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(1, false, null, null));

        Assert.IsType<BadRequestObjectResult>(result);
    }

    [Fact]
    public async Task CreateConversation_Direct_ReturnsNotFound_WhenRecipientDoesNotExist()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(999, false, null, null));

        Assert.IsType<NotFoundObjectResult>(result);
    }

    // ── CreateConversation (group) ─────────────────────────────────────────────

    [Fact]
    public async Task CreateConversation_Group_CreatesGroupWithAllMembers()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(null, true, "Squad", [2, 3]));

        var created = Assert.IsType<CreatedAtActionResult>(result);
        var dto = Assert.IsType<DirectConversationDto>(created.Value);
        Assert.True(dto.IsGroup);
        Assert.Equal("Squad", dto.GroupName);
        // creator (1) plus the two invited members
        Assert.Equal(3, dto.Members.Count);
    }

    [Fact]
    public async Task CreateConversation_Group_ReturnsBadRequest_WhenMemberUnknown()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .CreateConversation(new DirectMessagesController.CreateConversationRequest(null, true, "Squad", [2, 999]));

        Assert.IsType<BadRequestObjectResult>(result);
    }

    // ── GetMessages ────────────────────────────────────────────────────────────

    [Fact]
    public async Task GetMessages_ReturnsOk_WithMessages_ForMember()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            ConversationId = conversation.Id, AuthorId = 1, Content = "Hello",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 2).GetMessages(conversation.Id, before: null);

        var ok = Assert.IsType<OkObjectResult>(result);
        var list = Assert.IsAssignableFrom<IEnumerable<DirectMessageDto>>(ok.Value);
        Assert.Single(list);
    }

    [Fact]
    public async Task GetMessages_ReturnsForbid_WhenNotMember()
    {
        var (db, conversation) = await SeedConversationAsync();

        var result = await CreateController(db, userId: 3).GetMessages(conversation.Id, before: null);

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task GetMessages_Paginates_WithBeforeParam()
    {
        var (db, conversation) = await SeedConversationAsync();
        for (var i = 1; i <= 3; i++)
        {
            db.DirectMessages.Add(new DirectMessage
            {
                Id = i, ConversationId = conversation.Id, AuthorId = 1, Content = $"msg{i}",
                CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
            });
        }
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).GetMessages(conversation.Id, before: 3);

        var ok = Assert.IsType<OkObjectResult>(result);
        var list = Assert.IsAssignableFrom<IEnumerable<DirectMessageDto>>(ok.Value).ToList();
        Assert.DoesNotContain(list, m => m.Id >= 3);
    }

    // ── GetMessage ─────────────────────────────────────────────────────────────

    [Fact]
    public async Task GetMessage_ReturnsOk_ForMember()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            Id = 5, ConversationId = conversation.Id, AuthorId = 1, Content = "Hi",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 2).GetMessage(5);

        var ok = Assert.IsType<OkObjectResult>(result);
        var dto = Assert.IsType<DirectMessageDto>(ok.Value);
        Assert.Equal(5, dto.Id);
    }

    [Fact]
    public async Task GetMessage_ReturnsNotFound_WhenMissing()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1).GetMessage(123);

        Assert.IsType<NotFoundResult>(result);
    }

    [Fact]
    public async Task GetMessage_ReturnsForbid_WhenNotMember()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            Id = 6, ConversationId = conversation.Id, AuthorId = 1, Content = "Hi",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 3).GetMessage(6);

        Assert.IsType<ForbidResult>(result);
    }

    // ── SendMessage ────────────────────────────────────────────────────────────

    [Fact]
    public async Task SendMessage_ReturnsCreated_AndBroadcasts_ForMember()
    {
        var (db, conversation) = await SeedConversationAsync();

        var result = await CreateController(db, userId: 1)
            .SendMessage(conversation.Id, new DirectMessagesController.SendDirectMessageRequest("Hi", null));

        Assert.IsType<CreatedAtActionResult>(result);
        _clientProxy.Verify(p => p.SendCoreAsync("ReceiveDirectMessage", It.IsAny<object[]>(), default), Times.Once);
    }

    [Fact]
    public async Task SendMessage_ReturnsForbid_WhenNotMember()
    {
        var (db, conversation) = await SeedConversationAsync();

        var result = await CreateController(db, userId: 3)
            .SendMessage(conversation.Id, new DirectMessagesController.SendDirectMessageRequest("Hi", null));

        Assert.IsType<ForbidResult>(result);
        _clientProxy.Verify(p => p.SendCoreAsync(It.IsAny<string>(), It.IsAny<object[]>(), default), Times.Never);
    }

    // ── EditMessage ────────────────────────────────────────────────────────────

    [Fact]
    public async Task EditMessage_ReturnsOk_SetsIsEdited_AndBroadcasts()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            Id = 10, ConversationId = conversation.Id, AuthorId = 1, Content = "original",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1)
            .EditMessage(10, new DirectMessagesController.EditDirectMessageRequest("edited"));

        var ok = Assert.IsType<OkObjectResult>(result);
        var dto = Assert.IsType<DirectMessageDto>(ok.Value);
        Assert.Equal("edited", dto.Content);
        Assert.True(dto.IsEdited);
        _clientProxy.Verify(p => p.SendCoreAsync("DirectMessageEdited", It.IsAny<object[]>(), default), Times.Once);
    }

    [Fact]
    public async Task EditMessage_ReturnsForbid_WhenNotAuthor()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            Id = 11, ConversationId = conversation.Id, AuthorId = 2, Content = "x",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1)
            .EditMessage(11, new DirectMessagesController.EditDirectMessageRequest("hack"));

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task EditMessage_ReturnsNotFound_WhenMissing()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1)
            .EditMessage(404, new DirectMessagesController.EditDirectMessageRequest("x"));

        Assert.IsType<NotFoundResult>(result);
    }

    // ── DeleteMessage ──────────────────────────────────────────────────────────

    [Fact]
    public async Task DeleteMessage_ReturnsNoContent_AndBroadcasts()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            Id = 20, ConversationId = conversation.Id, AuthorId = 1, Content = "bye",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).DeleteMessage(20);

        Assert.IsType<NoContentResult>(result);
        _clientProxy.Verify(p => p.SendCoreAsync("DirectMessageDeleted", It.IsAny<object[]>(), default), Times.Once);
        Assert.Empty(await db.DirectMessages.ToListAsync());
    }

    [Fact]
    public async Task DeleteMessage_ReturnsForbid_WhenNotAuthor()
    {
        var (db, conversation) = await SeedConversationAsync();
        db.DirectMessages.Add(new DirectMessage
        {
            Id = 21, ConversationId = conversation.Id, AuthorId = 2, Content = "x",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).DeleteMessage(21);

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task DeleteMessage_ReturnsNotFound_WhenMissing()
    {
        var db = await SeedUsersAsync();

        var result = await CreateController(db, userId: 1).DeleteMessage(404);

        Assert.IsType<NotFoundResult>(result);
    }
}
