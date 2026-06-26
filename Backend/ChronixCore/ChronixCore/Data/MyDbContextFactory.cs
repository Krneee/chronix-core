using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace ChronixCore.Data;

// Used only by the EF tooling (dotnet ef) at design time so migrations can be
// generated/scaffolded without a live database. The running app still resolves
// the DbContext via Program.cs (which auto-detects the MySQL server version).
public class MyDbContextFactory : IDesignTimeDbContextFactory<MyDbContext>
{
    public MyDbContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<MyDbContext>()
            .UseMySql(
                "Server=localhost;Database=ChronixCore;User=root;Password=",
                new MySqlServerVersion(new Version(8, 0, 0)))
            .Options;
        return new MyDbContext(options);
    }
}
