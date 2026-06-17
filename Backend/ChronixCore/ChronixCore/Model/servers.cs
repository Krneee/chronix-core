using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class servers
{
    public int id { get; set; }
    public int ownerId  { get; set; }
    public string name { get; set; }
    public string description { get; set; }
    public string iconUrl { get; set; }
    public Boolean isPublic { get; set; }
    public DateTime createDate { get; set; }
    
    [ForeignKey("ownerId")]
    public users owner { get; set; }
}