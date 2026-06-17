using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Data;

public class MyDbContext : DbContext
{
    public MyDbContext(DbContextOptions options) : base(options)
    {
        
    }
}