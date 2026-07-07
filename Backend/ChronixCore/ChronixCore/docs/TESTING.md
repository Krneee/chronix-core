# Testing (Backend)

Unit tests for the controllers, in the [tests/](../../tests/) project
(`ChronixCore.Tests`). **xUnit** + the **EF Core InMemory** provider + **Moq**
for the SignalR hub. No live MySQL, no HTTP host — each test news up a controller
directly against an in-memory `MyDbContext` and asserts on the returned
`IActionResult`.

## Running

From `Backend/ChronixCore/`:

```bash
dotnet test
```

The test project targets `net10.0` and references
`Microsoft.EntityFrameworkCore.InMemory`, `Moq`, `Microsoft.AspNetCore.Mvc.Testing`,
`coverlet.collector` (coverage), and the main `ChronixCore` project.

## Layout

```
tests/
├── Controllers/
│   ├── AuthControllerTests.cs           # register/login/oauth
│   ├── ServersControllerTests.cs        # create/update/membership/ownership
│   ├── FriendshipControllerTests.cs     # request/accept/block/remove
│   ├── MessagesControllerTests.cs       # channel messages + reactions
│   └── DirectMessagesControllerTests.cs # DMs/groups (the largest suite)
└── Helpers/
    ├── DbHelper.cs    # CreateInMemory() → a fresh MyDbContext per test
    └── AuthHelper.cs  # CreateUser(id) → a ClaimsPrincipal with the "sub" claim
```

## The two helpers do the heavy lifting

Everything hinges on two tiny helpers that stand in for the parts of the
framework a unit test can't spin up:

### `DbHelper.CreateInMemory` — a throwaway database

```csharp
var options = new DbContextOptionsBuilder<MyDbContext>()
    .UseInMemoryDatabase(dbName ?? Guid.NewGuid().ToString())
    .Options;
return new MyDbContext(options);
```

A unique database name per call means tests are fully isolated — no shared state,
no cleanup, no ordering dependencies. Each test seeds exactly the users/servers/
messages it needs, then exercises one controller action.

### `AuthHelper.CreateUser` — faking the authenticated caller

Controllers read the caller via `User.GetUserId()`, which reads the `sub` claim
(see [AUTHENTICATION.md](AUTHENTICATION.md)). Tests build a `ClaimsPrincipal` with
just that claim and attach it to a `DefaultHttpContext`:

```csharp
var claims = new[] { new Claim(JwtRegisteredClaimNames.Sub, userId.ToString()) };
controller.ControllerContext = new ControllerContext {
    HttpContext = new DefaultHttpContext { User = AuthHelper.CreateUser(userId) }
};
```

This is what lets a test say "user 3 tries to read user 1's conversation" and
assert a `ForbidResult` — impersonation is a one-line claim change, no real JWT
needed.

## Mocking the SignalR hub

Controllers that push realtime events take an `IHubContext<ChatHub>`. Tests that
exercise those (e.g. [DirectMessagesControllerTests](../../tests/Controllers/DirectMessagesControllerTests.cs))
inject a Moq chain so the `hub.Clients.Group(...).SendAsync(...)` calls are
no-ops that don't throw:

```csharp
Mock<IHubContext<ChatHub>> _hub;
Mock<IHubClients> _hubClients;
Mock<IClientProxy> _clientProxy;
// wired so Clients.Group(...) / Clients.User(...) return the proxy
new DirectMessagesController(db, _hub.Object);
```

The tests care about the **HTTP-shaped outcome** (status code + returned DTO +
DB state), not the realtime side effects — so the hub is stubbed rather than
verified in most cases.

## What the tests assert

Typical shape: seed → call the action → `Assert.IsType<...Result>(result)` on the
`IActionResult`, then check the DTO and/or the resulting DB rows. The suites
concentrate on the branch logic that's easy to get wrong:

- **Authorization branches** — member vs non-member vs owner (`Forbid` vs `Ok`),
  self-only rules (`user 3` can't read `user 1`'s DM).
- **Not-found / conflict** — missing ids (404), duplicates like an existing
  friendship or membership (409).
- **State transitions** — friend request → accepted/blocked, ownership
  auto-transfer on owner-leave, membership added on create.
- **Pagination** — `before`/`limit` returning the right slice.

## What's not covered

- **The SignalR hub itself** ([ChatHub](../Hubs/ChatHub.cs)) — presence/voice/call
  signaling isn't unit-tested; it needs a real hub caller context and is better
  exercised end-to-end from a client.
- **External auth** ([ExternalAuthService](../Services/ExternalAuthService.cs)) —
  the Google/GitHub HTTP exchanges aren't mocked out in a suite here.
- **EF InMemory caveat** — it doesn't enforce relational constraints or run real
  SQL, so anything relying on true DB behavior (cascade deletes,
  `ExecuteDeleteAsync`/`ExecuteUpdateAsync` semantics, unique indexes) is only
  partially represented; those paths lean on manual/integration testing against
  a real MySQL.
