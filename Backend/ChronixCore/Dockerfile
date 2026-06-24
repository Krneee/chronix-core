# Build context = Backend/ChronixCore  (contains ChronixCore/ and tests/)
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Restore first (better layer caching)
COPY ChronixCore/ChronixCore.csproj ChronixCore/
RUN dotnet restore ChronixCore/ChronixCore.csproj

# Build & publish
COPY ChronixCore/ ChronixCore/
RUN dotnet publish ChronixCore/ChronixCore.csproj -c Release -o /app/publish /p:UseAppHost=false

# Runtime image
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish .

# Listen on 8080 inside the container (Coolify maps this)
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "ChronixCore.dll"]
