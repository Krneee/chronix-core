using System.ComponentModel.DataAnnotations.Schema;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Model;

public class roles
{
    public int id { get; set; }
    public int serverId  { get; set; }
    public string name { get; set; }
    public string color  { get; set; }
    public int position { get; set; }
    public Boolean isDefault { get; set; }
    public DateTime createDate { get; set; }
    
    [ForeignKey("serverId")] public servers server { get; set; }
}

public class Rolepermissions
{
    public int roleId { get; set; }
    public string permissionId { get; set; }
    
    [ForeignKey("roleId")] public roles role { get; set; }
}