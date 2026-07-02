using System.Text;
using ChronixCore.Data;
using ChronixCore.Hubs;
using ChronixCore.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;

namespace ChronixCore;

public class Program
{
    public static void Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);

        // ── Database ──────────────────────────────────────────────────────────
        var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");

        builder.Services.AddDbContext<MyDbContext>(options =>
            options.UseMySql(connectionString, ServerVersion.AutoDetect(connectionString))
        );

        // ── JWT Authentication ────────────────────────────────────────────────
        var jwtKey = builder.Configuration["Jwt:Key"]!;

        builder.Services.AddScoped<ITokenService, TokenService>();

        // Verifies Google/Microsoft sign-in codes server-side. Registered as a
        // singleton so each provider's JWKS (signing keys) get cached across
        // requests instead of being re-fetched on every login.
        builder.Services.AddHttpClient();
        builder.Services.AddSingleton<IExternalAuthService, ExternalAuthService>();

        builder.Services
            .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                // Keep claim types as-is (e.g. "sub") instead of remapping them to long
                // URIs. The default JsonWebTokenHandler ignores the old
                // JwtSecurityTokenHandler.DefaultInboundClaimTypeMap, so this switch is
                // the handler-agnostic way to stop "sub" becoming NameIdentifier —
                // otherwise GetUserId() reads "sub" as null and every authed call 500s.
                options.MapInboundClaims = false;

                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidateAudience = true,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    ValidIssuer = builder.Configuration["Jwt:Issuer"],
                    ValidAudience = builder.Configuration["Jwt:Audience"],
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
                };

                // SignalR clients can't set custom headers on the WebSocket/SSE transports,
                // so the JS client appends the token as a query string instead. Without this,
                // those transports stay unauthenticated and the hub connection fails.
                options.Events = new JwtBearerEvents
                {
                    OnMessageReceived = context =>
                    {
                        var accessToken = context.Request.Query["access_token"];
                        if (!string.IsNullOrEmpty(accessToken) &&
                            context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                        {
                            context.Token = accessToken;
                        }

                        return Task.CompletedTask;
                    }
                };
            });

        builder.Services.AddAuthorization(options =>
        {
            // Every endpoint requires authentication by default.
            // Endpoints that should be public (e.g. login, register) must opt out with [AllowAnonymous].
            options.FallbackPolicy = new Microsoft.AspNetCore.Authorization.AuthorizationPolicyBuilder()
                .RequireAuthenticatedUser()
                .Build();
        });

        // ── CORS (Electron + Web frontend) ───────────────────────────────────
        builder.Services.AddCors(options =>
        {
            options.AddPolicy("FrontendDev", policy =>
            {
                policy.WithOrigins(
                        "null", // Electron loads via file://, which the browser reports as the "null" origin
                        "http://localhost:5500"
                    )
                    .AllowAnyMethod()
                    .AllowAnyHeader()
                    .AllowCredentials();
            });
        });

        // ── Controllers & Swagger ─────────────────────────────────────────────
        builder.Services.AddControllers()
            .ConfigureApiBehaviorOptions(options =>
            {
                options.InvalidModelStateResponseFactory = context =>
                {
                    var errors = context.ModelState
                        .Where(e => e.Value?.Errors.Count > 0)
                        .ToDictionary(
                            e => e.Key,
                            e => e.Value!.Errors.Select(x => x.ErrorMessage).ToArray()
                        );
                    return new BadRequestObjectResult(new { errors });
                };
            });
        builder.Services.AddSignalR();

        // Make Context.UserIdentifier resolve from the "sub" claim (see SubUserIdProvider),
        // otherwise targeted hub calls (Clients.User) in ChatHub reach nobody.
        builder.Services.AddSingleton<IUserIdProvider, SubUserIdProvider>();

        builder.Services.AddSwaggerGen(options =>
        {
            options.SwaggerDoc("v1", new OpenApiInfo { Title = "ChronixCore API", Version = "v1" });

            // Define the Bearer token scheme so the Swagger UI shows an "Authorize" button
            options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
            {
                Name = "Authorization",
                Type = SecuritySchemeType.Http,
                Scheme = "bearer",
                BearerFormat = "JWT",
                In = ParameterLocation.Header,
            });

            // Apply the Bearer scheme to all endpoints globally.
            // The reference must be tied to the document so it resolves to
            // components/securitySchemes/Bearer — otherwise it serializes empty
            // and Swagger UI never attaches the token (every call returns 401).
            options.AddSecurityRequirement(document => new OpenApiSecurityRequirement
            {
                { new OpenApiSecuritySchemeReference("Bearer", document), [] }
            });
        });

        // ─────────────────────────────────────────────────────────────────────
        var app = builder.Build();

        // Apply any pending EF Core migrations on startup so the schema exists in
        // every environment (the deployed container has no `dotnet ef` available).
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<MyDbContext>();
            db.Database.Migrate();
            SeedDefaultRoles(db).GetAwaiter().GetResult();
            FixStalePermissionIds(db).GetAwaiter().GetResult();
        }

        // ── Middleware pipeline ───────────────────────────────────────────────
        // Must be first so every unhandled exception is caught, regardless of which
        // middleware further down throws.
        app.UseMiddleware<ChronixCore.Middleware.ExceptionMiddleware>();

        if (app.Environment.IsDevelopment())
        {
            app.UseSwagger();
            app.UseSwaggerUI(c => c.SwaggerEndpoint("/swagger/v1/swagger.json", "ChronixCore v1"));
        }

        // In Development we skip HTTPS redirection so the API is reachable over plain
        // HTTP without trusting the dev certificate. In production HTTPS is enforced.
        if (!app.Environment.IsDevelopment())
            app.UseHttpsRedirection();


        app.UseCors("FrontendDev");
        // wwwroot/uploads is otherwise only created lazily on the first image
        // attachment upload (see AttachmentStorage) — ensuring it exists here
        // means app.WebRootFileProvider is never resolving against a missing
        // directory, regardless of hosting environment quirks.
        Directory.CreateDirectory(Path.Combine(app.Environment.ContentRootPath, "wwwroot", "uploads"));
        // Serves wwwroot/uploads/* — where message/DM image attachments now
        // live on disk instead of being inlined as base64 in the DB (see
        // AttachmentStorage). No auth on this: attachment URLs act as
        // unguessable bearer links, same trust model as most chat apps' CDN
        // links.
        app.UseStaticFiles();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapHub<ChatHub>("/hubs/chat");
        app.MapControllers();

        app.Run();
    }

    // Servers created before role-based permissions existed have no roles at all.
    // Give each of them the same default "Mitglied" role new servers get, so
    // existing members keep being able to send messages / create invites.
    private static async Task SeedDefaultRoles(MyDbContext db)
    {
        var serverIdsWithoutDefaultRole = await db.Servers
            .Where(s => !db.Roles.Any(r => r.ServerId == s.Id && r.IsDefault))
            .Select(s => s.Id)
            .ToListAsync();

        foreach (var serverId in serverIdsWithoutDefaultRole)
        {
            var role = new ChronixCore.Model.Role
            {
                ServerId  = serverId,
                Name      = "Mitglied",
                Color     = "#99aab5",
                Position  = 0,
                IsDefault = true,
                CreatedAt = DateTime.UtcNow
            };
            db.Roles.Add(role);
            await db.SaveChangesAsync();

            db.RolePermissions.AddRange(
                new ChronixCore.Model.RolePermission { RoleId = role.Id, PermissionId = ChronixCore.Model.Permissions.SendMessages },
                new ChronixCore.Model.RolePermission { RoleId = role.Id, PermissionId = ChronixCore.Model.Permissions.CreateInvite }
            );
        }

        if (serverIdsWithoutDefaultRole.Count > 0)
            await db.SaveChangesAsync();
    }

    // RolesController's PermissionCatalog used to expose permission ids that
    // didn't match what HasPermissionAsync actually checks ("manage_messages"
    // instead of "delete_messages", "manage_invites" instead of
    // "create_invite", plus a "mention_everyone" that was never checked
    // anywhere). Any role an owner had already ticked one of those boxes for
    // was silently broken — the checkbox looked set but granted nothing.
    // Remap/drop those rows once so already-configured roles start actually
    // working instead of only fixing it for roles created from now on.
    private static async Task FixStalePermissionIds(MyDbContext db)
    {
        var remap = new Dictionary<string, string>
        {
            ["manage_messages"] = ChronixCore.Model.Permissions.DeleteMessages,
            ["manage_invites"] = ChronixCore.Model.Permissions.CreateInvite,
        };

        foreach (var (staleId, correctId) in remap)
        {
            // Roles that somehow already have the correct id too would collide
            // on the composite (RoleId, PermissionId) key if we just renamed the
            // stale row — drop those as plain duplicates first.
            var duplicates = await db.RolePermissions
                .Where(rp => rp.PermissionId == staleId)
                .Where(rp => db.RolePermissions.Any(other => other.RoleId == rp.RoleId && other.PermissionId == correctId))
                .ToListAsync();
            db.RolePermissions.RemoveRange(duplicates);
            await db.SaveChangesAsync();

            var stalePermissions = await db.RolePermissions
                .Where(rp => rp.PermissionId == staleId)
                .ToListAsync();
            foreach (var rp in stalePermissions)
                rp.PermissionId = correctId;
        }

        // "mention_everyone" was never wired to any authorization check, so
        // there's nothing to remap it to — just clear the dead rows.
        var deadPermissions = await db.RolePermissions
            .Where(rp => rp.PermissionId == "mention_everyone")
            .ToListAsync();
        db.RolePermissions.RemoveRange(deadPermissions);

        await db.SaveChangesAsync();
    }
}