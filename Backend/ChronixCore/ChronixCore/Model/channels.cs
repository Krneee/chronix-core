using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public enum ChannelType{
    Text,
    Voice
}

public class Channels
{
    public int id { get; set; }
    public int ServerId { get; set; }
    public string Name { get; set; }
    public ChannelType Type { get; set; }
    public int position { get; set; }
    public string topic { get; set; }
    public Boolean isPrivate { get; set; }
    public DateTime CreatedAt { get; set; }
    
    [ForeignKey("ServerId")]
    public Server Server { get; set; }
}

public class ChannelsPermissionOverride
{
    public int id { get; set; }
    public int ChannelId { get; set; }
    public int RoleId { get; set; }
    public int Permission { get; set; }
    public int Allow { get; set; }

    [ForeignKey("ChannelId")]
    public Channels Channel { get; set; }

    [ForeignKey("RoleId")]
    public Role Role { get; set; }
}