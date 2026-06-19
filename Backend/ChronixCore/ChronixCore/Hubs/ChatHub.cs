namespace ChronixCore.Hubs;
using Microsoft.AspNetCore.Authorization;                                                                                                                                       
using Microsoft.AspNetCore.SignalR;   

[Authorize]
public class ChatHub : Hub
{
    // Client joins a Channel-Room 
    public async Task JoinChannel(string channelId)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, channelId);
    }
    
    // Client leaves a Channel-Room
    public async Task LeaveChannel(string channelId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, channelId);
    }
}