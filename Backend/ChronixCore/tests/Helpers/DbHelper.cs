using ChronixCore.Data;
using Microsoft.EntityFrameworkCore;

namespace ChronixCore.Tests.Helpers;

public static class DbHelper
{
    public static MyDbContext CreateInMemory(string? dbName = null)
    {
        var options = new DbContextOptionsBuilder<MyDbContext>()
            .UseInMemoryDatabase(dbName ?? Guid.NewGuid().ToString())
            .Options;

        return new MyDbContext(options);
    }
}