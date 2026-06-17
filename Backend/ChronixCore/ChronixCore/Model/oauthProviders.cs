using System.ComponentModel.DataAnnotations.Schema;

namespace ChronixCore.Model;

public class oauthProviders
{
    public int id { get; set; }
    
    public int userId { get; set; }
    public string provider { get; set; }
    public string providerUserId { get; set; }
    public string accessToken { get; set; }
    public string refreshToken { get; set; }
    
    public DateTime tokenExpiresAt { get; set; }
    public DateTime linkedAt  { get; set; }
    
    [ForeignKey("userId")]
    public users user { get; set; }
}