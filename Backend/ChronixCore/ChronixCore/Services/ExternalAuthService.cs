using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace ChronixCore.Services;

public record ExternalTokenResult(
    string ProviderUserId,
    string Email,
    string? Name,
    string AccessToken,
    string? RefreshToken,
    DateTime AccessTokenExpiresAt
);

public interface IExternalAuthService
{
    // Exchanges an authorization code for the provider's tokens, then verifies who
    // the user actually is via that provider directly (ID token signature for
    // Google, a direct API call for GitHub) — the client never gets to just
    // assert who it is. "platform" selects which registered OAuth client
    // (desktop vs. web) to use — see GetCredentials.
    Task<ExternalTokenResult> ExchangeCodeAsync(string provider, string code, string? codeVerifier, string redirectUri, string platform = "desktop");
}

public class ExternalAuthService : IExternalAuthService
{
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _config;

    public ExternalAuthService(IHttpClientFactory httpClientFactory, IConfiguration config)
    {
        _httpClientFactory = httpClientFactory;
        _config = config;
    }

    public Task<ExternalTokenResult> ExchangeCodeAsync(string provider, string code, string? codeVerifier, string redirectUri, string platform = "desktop") =>
        provider.ToLowerInvariant() switch
        {
            "google" => ExchangeGoogleAsync(code, codeVerifier, redirectUri, platform),
            "github" => ExchangeGitHubAsync(code, redirectUri, platform),
            _ => throw new InvalidOperationException($"Unsupported sign-in provider '{provider}'."),
        };

    // ── Google: standard OpenID Connect (PKCE code -> tokens -> verify ID token) ──

    private const string GoogleDiscoveryUrl = "https://accounts.google.com/.well-known/openid-configuration";
    private const string GoogleTokenEndpoint = "https://oauth2.googleapis.com/token";

    private static ConfigurationManager<OpenIdConnectConfiguration>? _googleConfigManager;
    private static readonly object GoogleConfigLock = new();

    private async Task<ExternalTokenResult> ExchangeGoogleAsync(string code, string? codeVerifier, string redirectUri, string platform)
    {
        var (clientId, clientSecret) = GetCredentials("google", platform);
        var http = _httpClientFactory.CreateClient();

        var tokenResponse = await http.PostAsync(GoogleTokenEndpoint, new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["client_id"] = clientId,
            ["client_secret"] = clientSecret,
            ["code"] = code,
            ["code_verifier"] = codeVerifier ?? "",
            ["redirect_uri"] = redirectUri,
            ["grant_type"] = "authorization_code",
        }));

        var responseBody = await tokenResponse.Content.ReadAsStringAsync();
        if (!tokenResponse.IsSuccessStatusCode)
            throw new InvalidOperationException($"google rejected the sign-in: {responseBody}");

        using var doc = JsonDocument.Parse(responseBody);
        var root = doc.RootElement;

        var idToken = root.TryGetProperty("id_token", out var idTokenProp) ? idTokenProp.GetString() : null;
        if (string.IsNullOrEmpty(idToken))
            throw new InvalidOperationException("google did not return an ID token.");

        var accessToken = root.TryGetProperty("access_token", out var accessTokenProp) ? accessTokenProp.GetString() : null;
        if (string.IsNullOrEmpty(accessToken))
            throw new InvalidOperationException("google did not return an access token.");

        var refreshToken = root.TryGetProperty("refresh_token", out var refreshTokenProp) ? refreshTokenProp.GetString() : null;
        var expiresIn = root.TryGetProperty("expires_in", out var expiresInProp) ? expiresInProp.GetInt32() : 3600;

        var claims = await ValidateGoogleIdTokenAsync(idToken, clientId);

        var subject = claims.FindFirst("sub")?.Value
            ?? throw new InvalidOperationException("google token is missing a subject claim.");
        var email = claims.FindFirst("email")?.Value
            ?? throw new InvalidOperationException("google did not share an email address. Make sure the 'email' scope is granted.");
        var name = claims.FindFirst("name")?.Value;

        return new ExternalTokenResult(subject, email, name, accessToken, refreshToken, DateTime.UtcNow.AddSeconds(expiresIn));
    }

    private async Task<ClaimsPrincipal> ValidateGoogleIdTokenAsync(string idToken, string clientId)
    {
        ConfigurationManager<OpenIdConnectConfiguration> configManager;
        lock (GoogleConfigLock)
        {
            _googleConfigManager ??= new ConfigurationManager<OpenIdConnectConfiguration>(
                GoogleDiscoveryUrl,
                new OpenIdConnectConfigurationRetriever(),
                _httpClientFactory.CreateClient());
            configManager = _googleConfigManager;
        }

        var openIdConfig = await configManager.GetConfigurationAsync();

        var validationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuers = new[] { "https://accounts.google.com", "accounts.google.com" },
            ValidateAudience = true,
            ValidAudience = clientId,
            ValidateLifetime = true,
            IssuerSigningKeys = openIdConfig.SigningKeys,
        };

        try
        {
            // JwtSecurityTokenHandler remaps short claim names to long .NET URIs by
            // default (e.g. "sub" -> ClaimTypes.NameIdentifier), so FindFirst("sub")
            // below would come back null. Same fix as the JWT bearer setup in
            // Program.cs — keep the provider's original claim names as-is.
            var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
            return handler.ValidateToken(idToken, validationParameters, out _);
        }
        catch (Exception ex)
        {
            throw new InvalidOperationException($"Could not verify the google sign-in token: {ex.Message}");
        }
    }

    // ── GitHub: plain OAuth2 (code -> access token -> ask the REST API who this is) ──
    // GitHub isn't an OpenID Connect provider — there's no signed ID token to verify.
    // Instead we prove identity by using the access token we just got back to call
    // GitHub's own API directly; the data it returns is inherently trustworthy since
    // we fetched it ourselves, server-to-server, using a token GitHub just issued us.

    private const string GitHubTokenEndpoint = "https://github.com/login/oauth/access_token";
    private const string GitHubUserEndpoint = "https://api.github.com/user";
    private const string GitHubUserEmailsEndpoint = "https://api.github.com/user/emails";

    private async Task<ExternalTokenResult> ExchangeGitHubAsync(string code, string redirectUri, string platform)
    {
        var (clientId, clientSecret) = GetCredentials("github", platform);
        var http = _httpClientFactory.CreateClient();

        var tokenRequest = new HttpRequestMessage(HttpMethod.Post, GitHubTokenEndpoint)
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = clientId,
                ["client_secret"] = clientSecret,
                ["code"] = code,
                ["redirect_uri"] = redirectUri,
            }),
        };
        tokenRequest.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

        var tokenResponse = await http.SendAsync(tokenRequest);
        var tokenBody = await tokenResponse.Content.ReadAsStringAsync();
        if (!tokenResponse.IsSuccessStatusCode)
            throw new InvalidOperationException($"github rejected the sign-in: {tokenBody}");

        using var tokenDoc = JsonDocument.Parse(tokenBody);
        var tokenRoot = tokenDoc.RootElement;

        if (tokenRoot.TryGetProperty("error", out var errorProp))
            throw new InvalidOperationException($"github rejected the sign-in: {errorProp.GetString()}");

        var accessToken = tokenRoot.TryGetProperty("access_token", out var accessTokenProp) ? accessTokenProp.GetString() : null;
        if (string.IsNullOrEmpty(accessToken))
            throw new InvalidOperationException("github did not return an access token.");

        using var userRequest = new HttpRequestMessage(HttpMethod.Get, GitHubUserEndpoint);
        AddGitHubHeaders(userRequest, accessToken);
        var userResponse = await http.SendAsync(userRequest);
        var userBody = await userResponse.Content.ReadAsStringAsync();
        if (!userResponse.IsSuccessStatusCode)
            throw new InvalidOperationException($"Could not read the GitHub profile: {userBody}");

        using var userDoc = JsonDocument.Parse(userBody);
        var userRoot = userDoc.RootElement;

        var id = userRoot.GetProperty("id").GetInt64();
        var login = userRoot.TryGetProperty("login", out var loginProp) ? loginProp.GetString() : null;
        var name = userRoot.TryGetProperty("name", out var nameProp) ? nameProp.GetString() : null;
        var email = userRoot.TryGetProperty("email", out var emailProp) ? emailProp.GetString() : null;

        // GitHub only includes "email" above if the user made it public — otherwise
        // we need the dedicated (authenticated-only) emails endpoint to find one.
        if (string.IsNullOrEmpty(email))
            email = await FindVerifiedGitHubEmailAsync(http, accessToken);

        if (string.IsNullOrEmpty(email))
            throw new InvalidOperationException("github did not share a verified e-mail address. Add/verify one at github.com/settings/emails and try again.");

        return new ExternalTokenResult(id.ToString(), email, name ?? login, accessToken, null, DateTime.UtcNow.AddYears(1));
    }

    private static async Task<string?> FindVerifiedGitHubEmailAsync(HttpClient http, string accessToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, GitHubUserEmailsEndpoint);
        AddGitHubHeaders(request, accessToken);
        var response = await http.SendAsync(request);
        if (!response.IsSuccessStatusCode) return null;

        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        foreach (var entry in doc.RootElement.EnumerateArray())
        {
            var primary = entry.TryGetProperty("primary", out var p) && p.GetBoolean();
            var verified = entry.TryGetProperty("verified", out var v) && v.GetBoolean();
            if (primary && verified)
                return entry.GetProperty("email").GetString();
        }
        return null;
    }

    private static void AddGitHubHeaders(HttpRequestMessage request, string accessToken)
    {
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        // The GitHub API rejects requests with no User-Agent at all.
        request.Headers.UserAgent.Add(new ProductInfoHeaderValue("ChronixCore", "1.0"));
    }

    // Desktop (Electron) and Web need separate OAuth client registrations —
    // Google's Desktop client type only accepts loopback redirects and GitHub
    // OAuth Apps only support one fixed callback URL each, so neither can
    // point at a real web origin. "platform" picks which one to read.
    private (string ClientId, string ClientSecret) GetCredentials(string provider, string platform)
    {
        var section = platform == "web" ? _config.GetSection($"OAuth:{provider}:Web") : _config.GetSection($"OAuth:{provider}");
        var clientId = section["ClientId"];
        var clientSecret = section["ClientSecret"];
        if (string.IsNullOrEmpty(clientId) || string.IsNullOrEmpty(clientSecret))
            throw new InvalidOperationException($"{provider} sign-in is not configured on the server yet.");
        return (clientId, clientSecret);
    }
}
