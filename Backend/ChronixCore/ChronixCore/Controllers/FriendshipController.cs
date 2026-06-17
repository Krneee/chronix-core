using ChronixCore.Data;
using ChronixCore.Model;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Controllers;

[ApiController]
[Route("api/friendships")]
public class FriendshipController : ControllerBase
{
    private readonly MyDbContext _dbContext;

    public FriendshipController(MyDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    // GET /api/friendships/{userId}/friends
    // Returns all accepted friends of a user
    [HttpGet("{userId:int}/friends")]
    public async Task<IActionResult> GetFriends(int userId)
    {
        var userExists = await _dbContext.Users.AnyAsync(u => u.Id == userId);
        if (!userExists) return NotFound("User not found.");

        var friends = await _dbContext.GetFriendsAsync(userId);
        return Ok(friends);
    }

    // GET /api/friendships/{userId}/pending
    // Returns all incoming pending friend requests
    [HttpGet("{userId:int}/pending")]
    public async Task<IActionResult> GetPendingRequests(int userId)
    {
        var userExists = await _dbContext.Users.AnyAsync(u => u.Id == userId);
        if (!userExists) return NotFound("User not found.");

        var pending = await _dbContext.GetPendingRequestsAsync(userId);
        return Ok(pending);
    }

    // POST /api/friendships
    // Send a friend request from SenderId to ReceiverId
    [HttpPost]
    public async Task<IActionResult> SendFriendRequest([FromBody] SendFriendRequestDto request)
    {
        if (request.SenderId == request.ReceiverId)
            return BadRequest("You cannot send a friend request to yourself.");

        var senderExists   = await _dbContext.Users.AnyAsync(u => u.Id == request.SenderId);
        var receiverExists = await _dbContext.Users.AnyAsync(u => u.Id == request.ReceiverId);

        if (!senderExists)   return NotFound("Sender not found.");
        if (!receiverExists) return NotFound("Receiver not found.");

        // Block duplicate or existing relationships between the two users
        var alreadyExists = await _dbContext.Friendships.AnyAsync(f =>
            (f.SenderId == request.SenderId && f.ReceiverId == request.ReceiverId) ||
            (f.SenderId == request.ReceiverId && f.ReceiverId == request.SenderId));

        if (alreadyExists)
            return Conflict("A friendship or pending request already exists between these users.");

        var friendship = new Friendship
        {
            SenderId   = request.SenderId,
            ReceiverId = request.ReceiverId,
            Status     = FriendshipStatus.Pending,
            CreatedAt  = DateTime.UtcNow,
            UpdatedAt  = DateTime.UtcNow
        };

        _dbContext.Friendships.Add(friendship);
        await _dbContext.SaveChangesAsync();

        return StatusCode(201, new { friendship.Id, friendship.Status, friendship.CreatedAt });
    }

    // PATCH /api/friendships/{id}/accept
    // Accept a pending friend request — only the receiver may accept
    [HttpPatch("{id:int}/accept")]
    public async Task<IActionResult> AcceptFriendRequest(int id, [FromBody] RespondToRequestDto request)
    {
        var friendship = await _dbContext.Friendships.FindAsync(id);
        if (friendship is null) return NotFound();

        if (friendship.ReceiverId != request.UserId)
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
    public async Task<IActionResult> BlockUser(int id, [FromBody] RespondToRequestDto request)
    {
        var friendship = await _dbContext.Friendships.FindAsync(id);
        if (friendship is null) return NotFound();

        var isParticipant = friendship.SenderId   == request.UserId ||
                            friendship.ReceiverId == request.UserId;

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
    public async Task<IActionResult> RemoveFriendship(int id, [FromBody] RespondToRequestDto request)
    {
        var friendship = await _dbContext.Friendships.FindAsync(id);
        if (friendship is null) return NotFound();

        var isParticipant = friendship.SenderId   == request.UserId ||
                            friendship.ReceiverId == request.UserId;

        if (!isParticipant) return Forbid();

        _dbContext.Friendships.Remove(friendship);
        await _dbContext.SaveChangesAsync();

        return NoContent();
    }
}

public record SendFriendRequestDto(int SenderId, int ReceiverId);

// UserId identifies who is performing the action (sender or receiver)
public record RespondToRequestDto(int UserId);