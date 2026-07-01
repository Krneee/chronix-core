using System.ComponentModel.DataAnnotations;
using ChronixCore.Data;
using ChronixCore.Hubs;
using ChronixCore.Model;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Authorize]
[Route("api/friendships")]
public class FriendshipController : ControllerBase
{
    private readonly MyDbContext _dbContext;
    private readonly IHubContext<ChatHub> _hub;

    public FriendshipController(MyDbContext dbContext, IHubContext<ChatHub> hub)
    {
        _dbContext = dbContext;
        _hub = hub;
    }

    // GET /api/friendships
    // Returns all accepted friends of the current user
    [HttpGet]
    public async Task<IActionResult> GetFriends()
    {
        var friends = await _dbContext.GetFriendsAsync(User.GetUserId());
        return Ok(friends);
    }

    // GET /api/friendships/pending
    // Returns all incoming pending friend requests for the current user
    [HttpGet("pending")]
    public async Task<IActionResult> GetPendingRequests()
    {
        var pending = await _dbContext.GetPendingRequestsAsync(User.GetUserId());
        return Ok(pending);
    }

    // POST /api/friendships
    // Send a friend request from the current user to ReceiverId
    [HttpPost]
    public async Task<IActionResult> SendFriendRequest([FromBody] SendFriendRequestDto request)
    {
        var senderId = User.GetUserId();

        if (senderId == request.ReceiverId)
            return BadRequest("You cannot send a friend request to yourself.");

        var receiverExists = await _dbContext.Users.AnyAsync(u => u.Id == request.ReceiverId);
        if (!receiverExists) return NotFound("Receiver not found.");

        // Block duplicate or existing relationships between the two users
        var alreadyExists = await _dbContext.Friendships.AnyAsync(f =>
            (f.SenderId == senderId && f.ReceiverId == request.ReceiverId) ||
            (f.SenderId == request.ReceiverId && f.ReceiverId == senderId));

        if (alreadyExists)
            return Conflict("A friendship or pending request already exists between these users.");

        var friendship = new Friendship
        {
            SenderId   = senderId,
            ReceiverId = request.ReceiverId,
            Status     = FriendshipStatus.Pending,
            CreatedAt  = DateTime.UtcNow,
            UpdatedAt  = DateTime.UtcNow
        };

        _dbContext.Friendships.Add(friendship);
        await _dbContext.SaveChangesAsync();

        var sender = await _dbContext.Users.FindAsync(senderId);
        if (sender is not null)
        {
            await _hub.Clients.User(request.ReceiverId.ToString())
                .SendAsync("FriendRequestReceived", new
                {
                    friendshipId = friendship.Id,
                    senderName   = sender.DisplayName,
                    createdAt    = friendship.CreatedAt
                });
        }

        return StatusCode(201, new { friendship.Id, friendship.Status, friendship.CreatedAt });
    }

    // PATCH /api/friendships/{id}/accept
    // Accept a pending friend request — only the receiver may accept
    [HttpPatch("{id:int}/accept")]
    public async Task<IActionResult> AcceptFriendRequest(int id)
    {
        var friendship = await _dbContext.Friendships.FindAsync(id);
        if (friendship is null) return NotFound();

        if (friendship.ReceiverId != User.GetUserId())
            return Forbid();

        if (friendship.Status != FriendshipStatus.Pending)
            return BadRequest("Only pending requests can be accepted.");

        friendship.Status    = FriendshipStatus.Accepted;
        friendship.UpdatedAt = DateTime.UtcNow;

        await _dbContext.SaveChangesAsync();
        return Ok(new { friendship.Id, friendship.Status, friendship.UpdatedAt });
    }

    // PATCH /api/friendships/{id}/block
    // Block the other party — either user in the relationship may block
    [HttpPatch("{id:int}/block")]
    public async Task<IActionResult> BlockUser(int id)
    {
        var friendship = await _dbContext.Friendships.FindAsync(id);
        if (friendship is null) return NotFound();

        var userId = User.GetUserId();
        var isParticipant = friendship.SenderId == userId || friendship.ReceiverId == userId;
        if (!isParticipant) return Forbid();

        friendship.Status    = FriendshipStatus.Blocked;
        friendship.UpdatedAt = DateTime.UtcNow;

        await _dbContext.SaveChangesAsync();
        return Ok(new { friendship.Id, friendship.Status, friendship.UpdatedAt });
    }

    // DELETE /api/friendships/{id}
    // Decline a pending request or remove an existing friendship
    // The requesting user must be a participant
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> RemoveFriendship(int id)
    {
        var friendship = await _dbContext.Friendships.FindAsync(id);
        if (friendship is null) return NotFound();

        var userId = User.GetUserId();
        var isParticipant = friendship.SenderId == userId || friendship.ReceiverId == userId;
        if (!isParticipant) return Forbid();

        _dbContext.Friendships.Remove(friendship);
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }


    // POST /api/friendships/by-username
    [HttpPost("by-username")]
    public async Task<IActionResult> SendFriendRequestByUsername([FromBody] SendFriendRequestByUsernameDto request)
    {
        var senderId = User.GetUserId();

        var receiver = await _dbContext.FindUserByUsernameAsync(request.Username);
        
        if (receiver is null) return NotFound("User not found.");
        
        if (senderId == receiver.Id) return BadRequest("You cannot send a friend request to yourself.");
        
        var alreadyExists = await _dbContext.Friendships.AnyAsync(f =>
            (f.SenderId == senderId && f.ReceiverId == receiver.Id) ||
            (f.SenderId == receiver.Id && f.ReceiverId == senderId));
        
        if (alreadyExists)
            return Conflict("A friend request already exists between these users.");

        var friendship = new Friendship
        {
            SenderId = senderId,
            ReceiverId = receiver.Id,
            Status = FriendshipStatus.Pending,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };
        
        _dbContext.Friendships.Add(friendship);
        await _dbContext.SaveChangesAsync();

        var sender = await _dbContext.Users.FindAsync(senderId);
        if (sender is not null)
        {
            await _hub.Clients.User(receiver.Id.ToString())
                .SendAsync("FriendRequestReceived", new
                {
                    friendshipId = friendship.Id,
                    senderName   = sender.DisplayName,
                    createdAt    = friendship.CreatedAt
                });
        }

        return StatusCode(201, new { friendship.Id, friendship.Status, friendship.CreatedAt });
    }

}

public record SendFriendRequestDto(                                                                        
    [Required] int ReceiverId                                                                              
);                                                                                                         
                                                                                                             
public record SendFriendRequestByUsernameDto(                                                              
    [Required, MinLength(3), MaxLength(32)] string Username                                                
);     
