namespace ChronixCore.Model;

public class users
{
    public int id { get; set; }
    public string username { get; set; }
    public string displayname { get; set; }
    public string email { get; set; }
    public string passwordHash { get; set; }
    public string avatarUrl { get; set; }

    public Enum status { get; set; }
    public Boolean isVerified { get; set; }
    public DateTime created_at { get; set; }
    public DateTime updated_at { get; set; }
}