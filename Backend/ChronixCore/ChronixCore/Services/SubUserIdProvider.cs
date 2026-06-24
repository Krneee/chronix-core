using Microsoft.AspNetCore.SignalR;
using System.Security.Claims;

namespace ChronixCore.Services;

// SignalR's default provider derives Context.UserIdentifier from the
// ClaimTypes.NameIdentifier claim. Because the app disables inbound claim
// mapping (MapInboundClaims = false in Program.cs), the user id stays in the
// "sub" claim instead, so the default provider would return null and
// Clients.User(...) would target nobody — breaking the WebRTC signaling
// (SendOffer/SendAnswer/SendIceCandidate) in ChatHub.
//
// Reading "sub" explicitly (with NameIdentifier as a fallback) restores
// Context.UserIdentifier so per-user hub messages reach the right connection.
public class SubUserIdProvider : IUserIdProvider
{
    public string? GetUserId(HubConnectionContext connection) =>
        connection.User?.FindFirst("sub")?.Value
        ?? connection.User?.FindFirst(ClaimTypes.NameIdentifier)?.Value;
}
