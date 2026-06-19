using ChronixCore.Controllers;
using ChronixCore.Data;
using ChronixCore.Hubs;
using ChronixCore.Model;
using ChronixCore.Tests.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Moq;

namespace ChronixCore.Tests.Controllers;

public class MessagesControllerTests
{
    private readonly Mock<IHubContext<ChatHub>> _hub = new();
    private readonly Mock<IHubClients> _hubClients = new();
    private readonly Mock<IClientProxy> _clientProxy = new();

    public MessagesControllerTests()
    {
        _hub.Setup(h => h.Clients).Returns(_hubClients.Object);
        _hubClients.Setup(c => c.Group(It.IsAny<string>())).Returns(_clientProxy.Object);
        _clientProxy
            .Setup(p => p.SendCoreAsync(It.IsAny<string>(), It.IsAny<object[]>(), default))
            .Returns(Task.CompletedTask);
    }

    private MessagesController CreateController(MyDbContext db, int userId = 1)
    {
        var controller = new MessagesController(db, _hub.Object);
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext { User = AuthHelper.CreateUser(userId) }
        };
        return controller;
    }

    private static async Task<(MyDbContext db, User user, Channels channel)> SeedAsync()
    {
        var db = DbHelper.CreateInMemory();

        var user = new User
        {
            Id = 1, Username = "alice", DisplayName = "Alice", Email = "a@a.com",
            PasswordHash = "x", CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        };
        var server = new Server
        {
            Id = 1, Name = "S", OwnerId = 1, CreatedAt = DateTime.UtcNow
        };
        var channel = new Channels
        {
            Id = 1, ServerId = 1, Name = "general",
            Type = ChannelType.Text, CreatedAt = DateTime.UtcNow
        };

        db.Users.Add(user);
        db.Servers.Add(server);
        db.Channels.Add(channel);
        await db.SaveChangesAsync();

        return (db, user, channel);
    }

    [Fact]
    public async Task GetChannelMessages_ReturnsOk_WithMessages()
    {
        var (db, _, channel) = await SeedAsync();
        db.Messages.Add(new Message
        {
            ChannelId = channel.Id, AuthorId = 1, Content = "Hello",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db).GetChannelMessages(channel.Id, null);

        var ok = Assert.IsType<OkObjectResult>(result);
        var list = Assert.IsAssignableFrom<IEnumerable<MessageDto>>(ok.Value);
        Assert.Single(list);
    }

    [Fact]
    public async Task GetChannelMessages_Paginates_WithBeforeParam()
    {
        var (db, _, channel) = await SeedAsync();
        for (var i = 1; i <= 3; i++)
        {
            db.Messages.Add(new Message
            {
                Id = i, ChannelId = channel.Id, AuthorId = 1, Content = $"msg{i}",
                CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
            });
        }
        await db.SaveChangesAsync();

        var result = await CreateController(db).GetChannelMessages(channel.Id, before: 3);

        var ok = Assert.IsType<OkObjectResult>(result);
        var list = Assert.IsAssignableFrom<IEnumerable<MessageDto>>(ok.Value).ToList();
        Assert.DoesNotContain(list, m => m.Id >= 3);
    }

    [Fact]
    public async Task SendMessage_ReturnsCreated_AndBroadcasts()
    {
        var (db, _, channel) = await SeedAsync();
        var controller = CreateController(db, userId: 1);

        var result = await controller.SendMessage(new MessagesController.SendMessageRequest(channel.Id, "Hi", null));

        Assert.IsType<CreatedAtActionResult>(result);
        _clientProxy.Verify(p => p.SendCoreAsync("ReceiveMessage", It.IsAny<object[]>(), default), Times.Once);
    }

    [Fact]
    public async Task EditMessage_ReturnsOk_SetsIsEdited()
    {
        var (db, _, channel) = await SeedAsync();
        db.Messages.Add(new Message
        {
            Id = 10, ChannelId = channel.Id, AuthorId = 1, Content = "original",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).EditMessage(10, new MessagesController.EditMessageRequest("edited"));

        var ok = Assert.IsType<OkObjectResult>(result);
        var dto = Assert.IsType<MessageDto>(ok.Value);
        Assert.Equal("edited", dto.Content);
        Assert.True(dto.IsEdited);
    }

    [Fact]
    public async Task EditMessage_ReturnsForbid_WhenNotAuthor()
    {
        var (db, _, channel) = await SeedAsync();
        db.Messages.Add(new Message
        {
            Id = 11, ChannelId = channel.Id, AuthorId = 99, Content = "x",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).EditMessage(11, new MessagesController.EditMessageRequest("hack"));

        Assert.IsType<ForbidResult>(result);
    }

    [Fact]
    public async Task DeleteMessage_ReturnsNoContent_AndBroadcasts()
    {
        var (db, _, channel) = await SeedAsync();
        db.Messages.Add(new Message
        {
            Id = 20, ChannelId = channel.Id, AuthorId = 1, Content = "bye",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).DeleteMessage(20);

        Assert.IsType<NoContentResult>(result);
        _clientProxy.Verify(p => p.SendCoreAsync("MessageDeleted", It.IsAny<object[]>(), default), Times.Once);
    }

    [Fact]
    public async Task DeleteMessage_ReturnsForbid_WhenNotAuthor()
    {
        var (db, _, channel) = await SeedAsync();
        db.Messages.Add(new Message
        {
            Id = 21, ChannelId = channel.Id, AuthorId = 99, Content = "x",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var result = await CreateController(db, userId: 1).DeleteMessage(21);

        Assert.IsType<ForbidResult>(result);
    }
}