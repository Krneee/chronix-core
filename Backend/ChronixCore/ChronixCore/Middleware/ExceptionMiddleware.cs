// Global error handling middleware — sits at the very start of the pipeline so it
// catches exceptions thrown by any middleware or controller that runs after it.
// Instead of letting ASP.NET return a raw stack trace, it always writes a clean
// JSON error object so the client gets a predictable response shape.
namespace ChronixCore.Middleware;

public class ExceptionMiddleware(RequestDelegate next, ILogger<ExceptionMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            // Pass the request down to the next middleware in the pipeline.
            await next(context);
        }
        catch (UnauthorizedAccessException ex)
        {
            // Thrown by GetCurrentUserId() when the JWT contains no valid user ID.
            // Return 401 so the client knows it needs to re-authenticate.
            logger.LogWarning(ex, "Unauthorized access attempt on {Path}", context.Request.Path);
            context.Response.StatusCode = 401;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsJsonAsync(new { error = ex.Message });
        }
        catch (Exception ex)
        {
            // Catch-all for anything unexpected — log the full exception server-side
            // but only send a generic message to the client to avoid leaking internals.
            logger.LogError(ex, "Unhandled exception on {Path}", context.Request.Path);
            context.Response.StatusCode = 500;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsJsonAsync(new { error = "An unexpected error occurred." });
        }
    }
}