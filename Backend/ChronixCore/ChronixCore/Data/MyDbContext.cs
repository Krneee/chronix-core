using ChronixCore.Model;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Data;

public class MyDbContext : DbContext
{
    public MyDbContext(DbContextOptions options) : base(options)
    {
        
    }
    
    public DbSet<users> Users { get; set; }
    
}