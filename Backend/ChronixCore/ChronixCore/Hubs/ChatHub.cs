using ChronixCore.Data;
using ChronixCore.Model;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Hubs;

[Authorize]
public class ChatHub(MyDbContext db) : Hub
{
    // Tracks which voice channel each connectionId is currently in.
    // Needed so OnDisconnectedAsync can broadcast the departure without the client calling LeaveVoiceChannel first.
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> _voiceConnections = new();

    // Tracks which DM call (by conversationId) each connectionId is currently in.
    // Same purpose as _voiceConnections, but for 1:1/group DM calls.
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> _dmCallConnections = new();

    // userId -> active connection count (a user may be connected from multiple tabs/devices).
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<int, int> _online = new();

    // ── Presence (automatic online/offline + idle) ──────────────────────────────

    public override async Task OnConnectedAsync()
    {
        var userId = CurrentUserId();
        if (userId != 0)
        {
            var count = _online.AddOrUpdate(userId, 1, (_, c) => c + 1);
            // First live connection for this user → they just came online.
            if (count == 1) await SetStatusAndBroadcast(userId, UserStatus.Online);
        }
        await base.OnConnectedAsync();
    }

    // Client-driven presence change: manual status pick, or idle/active detection.
    public Task UpdatePresence(int status)
    {
        var userId = CurrentUserId();
        return userId == 0 ? Task.CompletedTask : SetStatusAndBroadcast(userId, (UserStatus)status);
    }

    private int CurrentUserId() => int.TryParse(Context.UserIdentifier, out var id) ? id : 0;

    private async Task SetStatusAndBroadcast(int userId, UserStatus status)
    {
        var user = await db.Users.FindAsync(userId);
        if (user is null) return;
        if (user.Status != status)
        {
            user.Status = status;
            await db.SaveChangesAsync();
        }
        await Clients.All.SendAsync("PresenceChanged", new { userId, status = (int)status });
    }

    // ── Text channels ─────────────────────────────────────────────────────────

    public async Task JoinChannel(string channelId)
    {
        if (!int.TryParse(channelId, out var id)) return;
        var channel = await db.Channels.FindAsync(id);
        if (channel is null) return;
        if (!await db.IsServerMemberAsync(channel.ServerId, CurrentUserId())) return;
        await Groups.AddToGroupAsync(Context.ConnectionId, channelId);
    }

    public async Task LeaveChannel(string channelId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, channelId);
    }

    // ── Direct message conversations ─────────────────────────────────────────

    // Group key is prefixed so DM rooms never collide with text-channel groups,
    // which are keyed by raw channelId (e.g. a channel and a conversation sharing ID "5").
    // Matches the "dm-{conversationId}" naming DirectMessagesController broadcasts to.
    private static string ConversationGroup(string conversationId) => $"dm-{conversationId}";

    public async Task JoinConversation(string conversationId)
    {
        if (!int.TryParse(conversationId, out var id)) return;
        var isMember = await db.DirectConversationMembers
            .AnyAsync(m => m.ConversationId == id && m.UserId == CurrentUserId());
        if (!isMember) return;
        await Groups.AddToGroupAsync(Context.ConnectionId, ConversationGroup(conversationId));
    }

    public async Task LeaveConversation(string conversationId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, ConversationGroup(conversationId));
    }

    // ── Typing indicators ────────────────────────────────────────────────────

    public async Task StartTyping(string channelId)
    {
        if (!int.TryParse(channelId, out var id)) return;
        var channel = await db.Channels.FindAsync(id);
        if (channel is null || !await db.IsServerMemberAsync(channel.ServerId, CurrentUserId())) return;
        var user = await db.Users.FindAsync(CurrentUserId());
        if (user is null) return;
        await Clients.OthersInGroup(channelId)
            .SendAsync("UserTyping", new { channelId, userId = user.Id, username = user.DisplayName });
    }

    public Task StopTyping(string channelId)
    {
        var userId = CurrentUserId();
        return Clients.OthersInGroup(channelId)
            .SendAsync("UserStoppedTyping", new { channelId, userId });
    }

    public async Task StartTypingDm(string conversationId)
    {
        if (!int.TryParse(conversationId, out var id)) return;
        if (!await db.DirectConversationMembers.AnyAsync(m => m.ConversationId == id && m.UserId == CurrentUserId())) return;
        var user = await db.Users.FindAsync(CurrentUserId());
        if (user is null) return;
        await Clients.OthersInGroup(ConversationGroup(conversationId))
            .SendAsync("DmUserTyping", new { conversationId = id, userId = user.Id, username = user.DisplayName });
    }

    public Task StopTypingDm(string conversationId)
    {
        if (!int.TryParse(conversationId, out var id)) return Task.CompletedTask;
        var userId = CurrentUserId();
        return Clients.OthersInGroup(ConversationGroup(conversationId))
            .SendAsync("DmUserStoppedTyping", new { conversationId = id, userId });
    }
    // ── Voice channels ────────────────────────────────────────────────────────

    // Group key is prefixed so voice and text rooms never collide (e.g. "voice_42")
    private static string VoiceGroup(string channelId) => $"voice_{channelId}";

    // Client calls this when entering a voice channel.
    // Server responds with "UserJoinedVoice" to all others already in the channel.
    // The joining client should then call SendOffer for each userId in the response's participant list.
    public async Task JoinVoiceChannel(string channelId)
    {
        if (!int.TryParse(channelId, out var id)) return;
        var channel = await db.Channels.FindAsync(id);
        if (channel is null) return;
        if (!await db.IsServerMemberAsync(channel.ServerId, CurrentUserId())) return;

        var group = VoiceGroup(channelId);
        var userId = Context.UserIdentifier;

        _voiceConnections[Context.ConnectionId] = channelId;
        await Groups.AddToGroupAsync(Context.ConnectionId, group);

        await Clients.OthersInGroup(group)
            .SendAsync("UserJoinedVoice", new { channelId, userId });
    }

    // Client calls this when leaving a voice channel intentionally.
    public async Task LeaveVoiceChannel(string channelId)
    {
        // Reject if the client sends a channelId that doesn't match the registered one
        if (!_voiceConnections.TryGetValue(Context.ConnectionId, out var registered) || registered != channelId)
            return;

        var group = VoiceGroup(channelId);
        var userId = Context.UserIdentifier;

        _voiceConnections.TryRemove(Context.ConnectionId, out _);
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, group);

        await Clients.OthersInGroup(group)
            .SendAsync("UserLeftVoice", new { channelId, userId });
    }

    // Client calls this to broadcast mute/deaf state changes to others in the same voice channel.
    public async Task UpdateVoiceState(string channelId, bool isMuted, bool isDeafened)
    {
        // Only forward if the user is actually registered in this voice channel
        if (!_voiceConnections.TryGetValue(Context.ConnectionId, out var registered) || registered != channelId)
            return;

        var userId = Context.UserIdentifier;

        await Clients.OthersInGroup(VoiceGroup(channelId))
            .SendAsync("VoiceStateUpdated", new { channelId, userId, isMuted, isDeafened });
    }

    // ── WebRTC Signaling ──────────────────────────────────────────────────────
    //
    // Flow:
    //   1. User A joins → receives "UserJoinedVoice" with existing participants
    //   2. A calls SendOffer(channelId, userBId, sdpOffer) for each participant
    //   3. B receives "ReceiveOffer" and calls SendAnswer(channelId, userAId, sdpAnswer)
    //   4. A receives "ReceiveAnswer" and the peer connection is nearly established
    //   5. Both sides exchange ICE candidates via SendIceCandidate until connected
    //   6. Audio stream flows directly peer-to-peer — SignalR is no longer involved

    // Send a WebRTC SDP offer to a specific user in the voice channel.
    // targetUserId: the UserIdentifier (sub claim) of the user to connect with.
    public async Task SendOffer(string channelId, string targetUserId, object sdpOffer)
    {
        var fromUserId = Context.UserIdentifier;

        await Clients.User(targetUserId)
            .SendAsync("ReceiveOffer", new { channelId, fromUserId, sdpOffer });
    }

    // Send a WebRTC SDP answer back to the user who sent the offer.
    public async Task SendAnswer(string channelId, string targetUserId, object sdpAnswer)
    {
        var fromUserId = Context.UserIdentifier;

        await Clients.User(targetUserId)
            .SendAsync("ReceiveAnswer", new { channelId, fromUserId, sdpAnswer });
    }

    // Send an ICE candidate to a specific peer.
    // Both sides call this repeatedly as candidates are discovered by the browser.
    public async Task SendIceCandidate(string channelId, string targetUserId, object candidate)
    {
        var fromUserId = Context.UserIdentifier;

        await Clients.User(targetUserId)
            .SendAsync("ReceiveIceCandidate", new { channelId, fromUserId, candidate });
    }

    // Tell the other party a 1:1 call was declined or hung up, so their "Calling…"
    // UI tears down instead of ringing forever.
    public async Task EndCall(string channelId, string targetUserId)
    {
        var fromUserId = Context.UserIdentifier;

        await Clients.User(targetUserId)
            .SendAsync("CallEnded", new { channelId, fromUserId });
    }

    // ── DM calls (1:1 and group) ─────────────────────────────────────────────
    //
    // Unlike voice channels, DM calls need an explicit "ring" step before anyone
    // joins the signaling group — you can't have someone's audio silently connect
    // without them accepting first. Flow:
    //   1. Caller joins the call group (JoinDmCall) then rings each callee (RingForCall).
    //   2. Callee shows an accept/decline prompt off "IncomingCallRing".
    //   3. On accept, the callee also calls JoinDmCall — this triggers "UserJoinedDmCall"
    //      for everyone already in the group, who each start a WebRTC offer to the
    //      new joiner via the existing SendOffer/SendAnswer/SendIceCandidate relay.
    //   4. Adding one more person later (group call) is the same: add them as a
    //      conversation member, then RingForCall them into the same conversationId.
    //   5. Escalating a 1:1 into a group re-points existing participants at the new
    //      conversationId via RelocateCall, so they leave/rejoin under the new id.

    private static string DmCallGroup(string conversationId) => $"dmcall_{conversationId}";

    // Client calls this to join (or start) a DM call for a conversation it's a member of.
    public async Task JoinDmCall(string conversationId)
    {
        if (!int.TryParse(conversationId, out var id)) return;
        if (!await db.DirectConversationMembers.AnyAsync(m => m.ConversationId == id && m.UserId == CurrentUserId())) return;

        var group = DmCallGroup(conversationId);
        var userId = Context.UserIdentifier;

        _dmCallConnections[Context.ConnectionId] = conversationId;
        await Groups.AddToGroupAsync(Context.ConnectionId, group);

        await Clients.OthersInGroup(group)
            .SendAsync("UserJoinedDmCall", new { conversationId, userId });
    }

    // Client calls this when leaving a DM call intentionally (hangup, or relocating
    // to a new conversationId after an escalation to a group call).
    public async Task LeaveDmCall(string conversationId)
    {
        if (!_dmCallConnections.TryGetValue(Context.ConnectionId, out var registered) || registered != conversationId)
            return;

        var group = DmCallGroup(conversationId);
        var userId = Context.UserIdentifier;

        _dmCallConnections.TryRemove(Context.ConnectionId, out _);
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, group);

        await Clients.OthersInGroup(group)
            .SendAsync("UserLeftDmCall", new { conversationId, userId });
    }

    // Rings a specific user to invite them into a DM call (fresh 1:1 call, or
    // inviting one more person into an ongoing/new group call).
    public async Task RingForCall(string targetUserId, string conversationId)
    {
        var fromUserId = Context.UserIdentifier;

        await Clients.User(targetUserId)
            .SendAsync("IncomingCallRing", new { conversationId, fromUserId });
    }

    // Tells an existing call participant that the call has moved to a new
    // conversationId (their 1:1 call was escalated into a group), so their client
    // can leave the old call group and join the new one.
    public async Task RelocateCall(string targetUserId, string oldConversationId, string newConversationId)
    {
        var fromUserId = Context.UserIdentifier;

        await Clients.User(targetUserId)
            .SendAsync("CallRelocated", new { oldConversationId, newConversationId, fromUserId });
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────────

    // Safety net for unexpected disconnects (browser tab closed, network drop, crash).
    // Broadcasts "UserLeftVoice" to remaining channel members so the UI stays in sync.
    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (_voiceConnections.TryRemove(Context.ConnectionId, out var channelId))
        {
            var group = VoiceGroup(channelId);
            var userId = Context.UserIdentifier;

            await Clients.OthersInGroup(group)
                .SendAsync("UserLeftVoice", new { channelId, userId });
        }

        if (_dmCallConnections.TryRemove(Context.ConnectionId, out var conversationId))
        {
            var group = DmCallGroup(conversationId);
            var userId = Context.UserIdentifier;

            await Clients.OthersInGroup(group)
                .SendAsync("UserLeftDmCall", new { conversationId, userId });
        }

        // Presence: drop one connection; when the user's last one closes, mark offline.
        var uid = CurrentUserId();
        if (uid != 0 && _online.TryGetValue(uid, out var count))
        {
            if (count <= 1) { _online.TryRemove(uid, out _); await SetStatusAndBroadcast(uid, UserStatus.Offline); }
            else _online[uid] = count - 1;
        }

        await base.OnDisconnectedAsync(exception);
    }
}