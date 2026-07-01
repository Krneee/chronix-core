using System.IdentityModel.Tokens.Jwt;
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
    // Exchanges a PKCE authorization code for the provider's tokens, then verifies
    // the ID token's signature and claims against that provider's published keys —
    // the client never gets to just assert who it is.
    Task<ExternalTokenResult> ExchangeCodeAsync(string provider, string code, string codeVerifier, string redirectUri);
}

public class ExternalAuthService : IExternalAuthService
{
    private static readonly Dictionary<string, string> DiscoveryUrls = new(StringComparer.OrdinalIgnoreCase)
    {
        ["google"] = "https://accounts.google.com/.well-known/openid-configuration",
        ["microsoft"] = "https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration",
    };

    private static readonly Dictionary<string, string> TokenEndpoints = new(StringComparer.OrdinalIgnoreCase)
    {
        ["google"] = "https://oauth2.googleapis.com/token",
        ["microsoft"] = "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    };

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _config;

    // Caches each provider's signing keys (auto-refreshed by the underlying
    // ConfigurationManager) instead of hitting the discovery/JWKS endpoints
    // on every single login.
    private static readonly Dictionary<string, ConfigurationManager<OpenIdConnectConfiguration>> ConfigManagers = new(StringComparer.OrdinalIgnoreCase);
    private static readonly object ConfigManagersLock = new();

    public ExternalAuthService(IHttpClientFactory httpClientFactory, IConfiguration config)
    {
        _httpClientFactory = httpClientFactory;
        _config = config;
    }

    public async Task<ExternalTokenResult> ExchangeCodeAsync(string provider, string code, string codeVerifier, string redirectUri)
    {
        if (!TokenEndpoints.TryGetValue(provider, out var tokenEndpoint))
            throw new InvalidOperationException($"Unsupported sign-in provider '{provider}'.");

        var (clientId, clientSecret) = GetCredentials(provider);
        var http = _httpClientFactory.CreateClient();

        var tokenResponse = await http.PostAsync(tokenEndpoint, new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["client_id"] = clientId,
            ["client_secret"] = clientSecret,
            ["code"] = code,
            ["code_verifier"] = codeVerifier,
            ["redirect_uri"] = redirectUri,
            ["grant_type"] = "authorization_code",
        }));

        var responseBody = await tokenResponse.Content.ReadAsStringAsync();
        if (!tokenResponse.IsSuccessStatusCode)
            throw new InvalidOperationException($"{provider} rejected the sign-in: {responseBody}");

        using var doc = JsonDocument.Parse(responseBody);
        var root = doc.RootElement;

        var idToken = root.TryGetProperty("id_token", out var idTokenProp) ? idTokenProp.GetString() : null;
        if (string.IsNullOrEmpty(idToken))
            throw new InvalidOperationException($"{provider} did not return an ID token.");

        var accessToken = root.TryGetProperty("access_token", out var accessTokenProp) ? accessTokenProp.GetString() : null;
        if (string.IsNullOrEmpty(accessToken))
            throw new InvalidOperationException($"{provider} did not return an access token.");

        var refreshToken = root.TryGetProperty("refresh_token", out var refreshTokenProp) ? refreshTokenProp.GetString() : null;
        var expiresIn = root.TryGetProperty("expires_in", out var expiresInProp) ? expiresInProp.GetInt32() : 3600;

        var claims = await ValidateIdTokenAsync(provider, idToken, clientId);

        var subject = claims.FindFirst("sub")?.Value
            ?? throw new InvalidOperationException($"{provider} token is missing a subject claim.");
        var email = claims.FindFirst("email")?.Value
            ?? throw new InvalidOperationException($"{provider} did not share an email address. Make sure the 'email' scope is granted.");
        var name = claims.FindFirst("name")?.Value;

        return new ExternalTokenResult(subject, email, name, accessToken, refreshToken, DateTime.UtcNow.AddSeconds(expiresIn));
    }

    private async Task<ClaimsPrincipal> ValidateIdTokenAsync(string provider, string idToken, string clientId)
    {
        var configManager = GetConfigManager(provider);
        var openIdConfig = await configManager.GetConfigurationAsync();

        var validationParameters = new TokenValidationParameters
        {
            // Microsoft's "common" endpoint mints tokens whose issuer is the caller's
            // actual tenant (not literally "common"), so we don't pin an exact issuer
            // here — signature + audience are what actually prove the token is ours.
            ValidateIssuer = false,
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
            var principal = handler.ValidateToken(idToken, validationParameters, out _);
            return principal;
        }
        catch (Exception ex)
        {
            throw new InvalidOperationException($"Could not verify the {provider} sign-in token: {ex.Message}");
        }
    }

    private ConfigurationManager<OpenIdConnectConfiguration> GetConfigManager(string provider)
    {
        lock (ConfigManagersLock)
        {
            if (!ConfigManagers.TryGetValue(provider, out var manager))
            {
                if (!DiscoveryUrls.TryGetValue(provider, out var discoveryUrl))
                    throw new InvalidOperationException($"Unsupported sign-in provider '{provider}'.");

                manager = new ConfigurationManager<OpenIdConnectConfiguration>(
                    discoveryUrl,
                    new OpenIdConnectConfigurationRetriever(),
                    _httpClientFactory.CreateClient());
                ConfigManagers[provider] = manager;
            }
            return manager;
        }
    }

    private (string ClientId, string ClientSecret) GetCredentials(string provider)
    {
        var section = _config.GetSection($"OAuth:{provider}");
        var clientId = section["ClientId"];
        var clientSecret = section["ClientSecret"];
        if (string.IsNullOrEmpty(clientId) || string.IsNullOrEmpty(clientSecret))
            throw new InvalidOperationException($"{provider} sign-in is not configured on the server yet.");
        return (clientId, clientSecret);
    }
}
