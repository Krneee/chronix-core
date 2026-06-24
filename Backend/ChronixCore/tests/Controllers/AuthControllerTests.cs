using ChronixCore.Controllers;
using ChronixCore.Data;
using ChronixCore.Model;
using ChronixCore.Services;
using ChronixCore.Tests.Helpers;
using Microsoft.AspNetCore.Mvc;
using Moq;

namespace ChronixCore.Tests.Controllers;

public class AuthControllerTests
{
    private readonly Mock<ITokenService> _tokenService = new();

    private AuthController CreateController(MyDbContext db)
        => new(db, _tokenService.Object);

    [Fact]
    public async Task Register_ReturnsOk_WithToken()
    {
        using var db = DbHelper.CreateInMemory();
        var controller = CreateController(db);
        _tokenService.Setup(t => t.CreateToken(It.IsAny<User>())).Returns("fake-jwt");

        var request = new RegisterRequest("testuser", "Test User", "test@example.com", "password123");
        var result = await controller.Register(request);

        var ok = Assert.IsType<OkObjectResult>(result);
        var response = Assert.IsType<AuthResponse>(ok.Value);
        Assert.Equal("fake-jwt", response.Token);
        Assert.Equal("testuser", response.User.Username);
    }

    [Fact]
    public async Task Register_ReturnsConflict_WhenUsernameTaken()
    {
        using var db = DbHelper.CreateInMemory();
        db.Users.Add(new User
        {
            Username = "testuser", Email = "other@example.com",
            DisplayName = "X", PasswordHash = "hash",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var controller = CreateController(db);
        var result = await controller.Register(new RegisterRequest("testuser", "X", "new@example.com", "pass"));

        Assert.IsType<ConflictObjectResult>(result);
    }

    [Fact]
    public async Task Register_ReturnsConflict_WhenEmailTaken()
    {
        using var db = DbHelper.CreateInMemory();
        db.Users.Add(new User
        {
            Username = "other", Email = "taken@example.com",
            DisplayName = "X", PasswordHash = "hash",
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var controller = CreateController(db);
        var result = await controller.Register(new RegisterRequest("newuser", "X", "taken@example.com", "pass"));

        Assert.IsType<ConflictObjectResult>(result);
    }

    [Fact]
    public async Task Login_ReturnsOk_WithValidCredentials()
    {
        using var db = DbHelper.CreateInMemory();
        var hash = BCrypt.Net.BCrypt.HashPassword("secret");
        db.Users.Add(new User
        {
            Username = "u", Email = "u@example.com", DisplayName = "U",
            PasswordHash = hash, CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        _tokenService.Setup(t => t.CreateToken(It.IsAny<User>())).Returns("tok");
        var controller = CreateController(db);
        var result = await controller.Login(new LoginRequest("u@example.com", "secret"));

        var ok = Assert.IsType<OkObjectResult>(result);
        Assert.IsType<AuthResponse>(ok.Value);
    }

    [Fact]
    public async Task Login_ReturnsUnauthorized_WithWrongPassword()
    {
        using var db = DbHelper.CreateInMemory();
        db.Users.Add(new User
        {
            Username = "u", Email = "u@example.com", DisplayName = "U",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("correct"),
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var controller = CreateController(db);
        var result = await controller.Login(new LoginRequest("u@example.com", "wrong"));

        Assert.IsType<UnauthorizedObjectResult>(result);
    }

    [Fact]
    public async Task Login_ReturnsUnauthorized_WhenEmailNotFound()
    {
        using var db = DbHelper.CreateInMemory();
        var controller = CreateController(db);
        var result = await controller.Login(new LoginRequest("nobody@example.com", "pass"));

        Assert.IsType<UnauthorizedObjectResult>(result);
    }
}