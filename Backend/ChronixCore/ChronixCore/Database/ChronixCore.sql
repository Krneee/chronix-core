
DROP DATABASE IF EXISTS ChronixCore;
CREATE DATABASE ChronixCore;
USE ChronixCore;

-- ------------------------------------------------------------
-- 1. BENUTZER (User Story 1, 2, 12)
-- ------------------------------------------------------------

CREATE TABLE Users (
    Id            INT          NOT NULL AUTO_INCREMENT,  -- PostgreSQL: SERIAL / SQL Server: INT IDENTITY(1,1)
    Username      VARCHAR(50)  NOT NULL UNIQUE,
    DisplayName   VARCHAR(100) NOT NULL,
    Email         VARCHAR(255) NOT NULL UNIQUE,
    PasswordHash  VARCHAR(255)     NULL,          -- NULL wenn nur OAuth genutzt wird
    AvatarUrl     VARCHAR(500)     NULL,
    Status        ENUM('Online','Away','Busy','Offline') NOT NULL DEFAULT 'Offline',
                                                  -- PostgreSQL: eigenen TYPE erstellen
    IsVerified    BOOLEAN      NOT NULL DEFAULT FALSE,
    CreatedAt     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UpdatedAt     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (Id)
);

-- ------------------------------------------------------------
-- 2. OAUTH-VERKNÜPFUNGEN (User Story 2)
-- ------------------------------------------------------------

CREATE TABLE OAuthProviders (
    Id             INT          NOT NULL AUTO_INCREMENT,
    UserId         INT          NOT NULL,
    Provider       VARCHAR(50)  NOT NULL,   -- 'Google' | 'GitHub' | 'Discord'
    ProviderUserId VARCHAR(255) NOT NULL,   -- externe ID beim Anbieter
    AccessToken    TEXT             NULL,
    RefreshToken   TEXT             NULL,
    TokenExpiresAt DATETIME         NULL,
    LinkedAt       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    UNIQUE (Provider, ProviderUserId),
    FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 3. FREUNDSCHAFTEN (User Story 11)
-- ------------------------------------------------------------

CREATE TABLE Friendships (
    Id         INT  NOT NULL AUTO_INCREMENT,
    SenderId   INT  NOT NULL,
    ReceiverId INT  NOT NULL,
    Status     ENUM('Pending','Accepted','Declined','Blocked') NOT NULL DEFAULT 'Pending',
    CreatedAt  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UpdatedAt  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    UNIQUE (SenderId, ReceiverId),
    FOREIGN KEY (SenderId)   REFERENCES Users(Id) ON DELETE CASCADE,
    FOREIGN KEY (ReceiverId) REFERENCES Users(Id) ON DELETE CASCADE,
    CONSTRAINT chk_no_self_friend CHECK (SenderId <> ReceiverId)
);

-- ------------------------------------------------------------
-- 4. SERVER / COMMUNITIES (User Story 3)
-- ------------------------------------------------------------

CREATE TABLE Servers (
    Id          INT          NOT NULL AUTO_INCREMENT,
    OwnerId     INT          NOT NULL,
    Name        VARCHAR(100) NOT NULL,
    Description TEXT             NULL,
    IconUrl     VARCHAR(500)     NULL,
    IsPublic    BOOLEAN      NOT NULL DEFAULT FALSE,
    CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    FOREIGN KEY (OwnerId) REFERENCES Users(Id) ON DELETE RESTRICT
);

-- ------------------------------------------------------------
-- 5. EINLADUNGEN (User Story 4)
-- ------------------------------------------------------------

CREATE TABLE Invites (
    Id          INT          NOT NULL AUTO_INCREMENT,
    ServerId    INT          NOT NULL,
    CreatorId   INT          NOT NULL,
    Code        VARCHAR(20)  NOT NULL UNIQUE,   -- zufällig generierter Kurzcode
    MaxUses     INT              NULL,           -- NULL = unbegrenzt
    UsesCount   INT          NOT NULL DEFAULT 0,
    ExpiresAt   DATETIME         NULL,           -- NULL = läuft nicht ab
    CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    FOREIGN KEY (ServerId)  REFERENCES Servers(Id) ON DELETE CASCADE,
    FOREIGN KEY (CreatorId) REFERENCES Users(Id)   ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 6. ROLLEN (User Story 8)
-- ------------------------------------------------------------

CREATE TABLE Roles (
    Id          INT          NOT NULL AUTO_INCREMENT,
    ServerId    INT          NOT NULL,
    Name        VARCHAR(50)  NOT NULL,
    Color       VARCHAR(7)       NULL,   -- Hex-Farbcode, z. B. '#FF5733'
    Position    INT          NOT NULL DEFAULT 0,  -- Reihenfolge / Priorität
    IsDefault   BOOLEAN      NOT NULL DEFAULT FALSE,  -- @everyone-Rolle
    CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    UNIQUE (ServerId, Name),
    FOREIGN KEY (ServerId) REFERENCES Servers(Id) ON DELETE CASCADE
);

-- Einzelne Berechtigungen als eigene Tabelle (flexibler als Bitmaske)
CREATE TABLE RolePermissions (
    RoleId      INT          NOT NULL,
    Permission  VARCHAR(100) NOT NULL,  -- z. B. 'SEND_MESSAGES', 'MANAGE_CHANNELS'
    PRIMARY KEY (RoleId, Permission),
    FOREIGN KEY (RoleId) REFERENCES Roles(Id) ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 7. SERVERMITGLIEDER (User Story 4, 8)
-- ------------------------------------------------------------

CREATE TABLE ServerMembers (
    Id        INT      NOT NULL AUTO_INCREMENT,
    ServerId  INT      NOT NULL,
    UserId    INT      NOT NULL,
    JoinedAt  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    UNIQUE (ServerId, UserId),
    FOREIGN KEY (ServerId) REFERENCES Servers(Id) ON DELETE CASCADE,
    FOREIGN KEY (UserId)   REFERENCES Users(Id)   ON DELETE CASCADE
);

-- Zuordnung Mitglied ↔ Rolle(n)
CREATE TABLE MemberRoles (
    MemberId  INT NOT NULL,
    RoleId    INT NOT NULL,
    PRIMARY KEY (MemberId, RoleId),
    FOREIGN KEY (MemberId) REFERENCES ServerMembers(Id) ON DELETE CASCADE,
    FOREIGN KEY (RoleId)   REFERENCES Roles(Id)         ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 8. KANÄLE (User Story 5, 9)
-- ------------------------------------------------------------

CREATE TABLE Channels (
    Id          INT          NOT NULL AUTO_INCREMENT,
    ServerId    INT          NOT NULL,
    Name        VARCHAR(100) NOT NULL,
    Type        ENUM('Text','Voice') NOT NULL DEFAULT 'Text',
    Position    INT          NOT NULL DEFAULT 0,
    Topic       VARCHAR(1024)    NULL,
    IsPrivate   BOOLEAN      NOT NULL DEFAULT FALSE,
    CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    FOREIGN KEY (ServerId) REFERENCES Servers(Id) ON DELETE CASCADE
);

-- Kanal-spezifische Berechtigungsüberschreibungen pro Rolle
CREATE TABLE ChannelPermissionOverrides (
    Id          INT          NOT NULL AUTO_INCREMENT,
    ChannelId   INT          NOT NULL,
    RoleId      INT          NOT NULL,
    Permission  VARCHAR(100) NOT NULL,
    Allow       BOOLEAN      NOT NULL DEFAULT TRUE,  -- TRUE = erlaubt, FALSE = verweigert
    PRIMARY KEY (Id),
    UNIQUE (ChannelId, RoleId, Permission),
    FOREIGN KEY (ChannelId) REFERENCES Channels(Id) ON DELETE CASCADE,
    FOREIGN KEY (RoleId)    REFERENCES Roles(Id)    ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 9. NACHRICHTEN IN KANÄLEN (User Story 6)
-- ------------------------------------------------------------

CREATE TABLE Messages (
    Id          BIGINT       NOT NULL AUTO_INCREMENT,   -- BIGINT für hohes Volumen
    ChannelId   INT          NOT NULL,
    AuthorId    INT              NULL,   -- NULL wenn Benutzer gelöscht wurde (SET NULL)
    Content     TEXT         NOT NULL,
    IsEdited    BOOLEAN      NOT NULL DEFAULT FALSE,
    IsPinned    BOOLEAN      NOT NULL DEFAULT FALSE,
    ReplyToId   BIGINT           NULL,   -- Antwort auf andere Nachricht
    CreatedAt   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),  -- Millisekunden-Präzision
    UpdatedAt   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (Id),
    FOREIGN KEY (ChannelId)  REFERENCES Channels(Id) ON DELETE CASCADE,
    FOREIGN KEY (AuthorId)   REFERENCES Users(Id)    ON DELETE SET NULL,
    FOREIGN KEY (ReplyToId)  REFERENCES Messages(Id) ON DELETE SET NULL
);

-- Anhänge / Uploads zu Nachrichten
CREATE TABLE MessageAttachments (
    Id          INT          NOT NULL AUTO_INCREMENT,
    MessageId   BIGINT       NOT NULL,
    FileName    VARCHAR(255) NOT NULL,
    FileUrl     VARCHAR(500) NOT NULL,
    FileSize    INT          NOT NULL,   -- Bytes
    MimeType    VARCHAR(100)     NULL,
    PRIMARY KEY (Id),
    FOREIGN KEY (MessageId) REFERENCES Messages(Id) ON DELETE CASCADE
);

-- Reaktionen auf Nachrichten
CREATE TABLE MessageReactions (
    Id          INT     NOT NULL AUTO_INCREMENT,
    MessageId   BIGINT  NOT NULL,
    UserId      INT     NOT NULL,
    Emoji       VARCHAR(50) NOT NULL,   -- Unicode-Emoji oder Custom-Emoji-ID
    CreatedAt   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    UNIQUE (MessageId, UserId, Emoji),
    FOREIGN KEY (MessageId) REFERENCES Messages(Id) ON DELETE CASCADE,
    FOREIGN KEY (UserId)    REFERENCES Users(Id)    ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 10. DIREKTNACHRICHTEN (User Story 7)
-- ------------------------------------------------------------

-- Konversation zwischen zwei Benutzern (oder Gruppenkonversation)
CREATE TABLE DirectConversations (
    Id          INT      NOT NULL AUTO_INCREMENT,
    IsGroup     BOOLEAN  NOT NULL DEFAULT FALSE,
    GroupName   VARCHAR(100) NULL,   -- nur bei Gruppen-DMs
    CreatedAt   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id)
);

CREATE TABLE DirectConversationMembers (
    ConversationId  INT NOT NULL,
    UserId          INT NOT NULL,
    JoinedAt        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (ConversationId, UserId),
    FOREIGN KEY (ConversationId) REFERENCES DirectConversations(Id) ON DELETE CASCADE,
    FOREIGN KEY (UserId)         REFERENCES Users(Id)               ON DELETE CASCADE
);

CREATE TABLE DirectMessages (
    Id              BIGINT       NOT NULL AUTO_INCREMENT,
    ConversationId  INT          NOT NULL,
    AuthorId        INT              NULL,   -- NULL wenn Benutzer gelöscht wurde (SET NULL)
    Content         TEXT         NOT NULL,
    IsEdited        BOOLEAN      NOT NULL DEFAULT FALSE,
    ReplyToId       BIGINT           NULL,
    CreatedAt       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UpdatedAt       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (Id),
    FOREIGN KEY (ConversationId) REFERENCES DirectConversations(Id) ON DELETE CASCADE,
    FOREIGN KEY (AuthorId)       REFERENCES Users(Id)               ON DELETE SET NULL,
    FOREIGN KEY (ReplyToId)      REFERENCES DirectMessages(Id)      ON DELETE SET NULL
);

-- ------------------------------------------------------------
-- 11. BENACHRICHTIGUNGEN (User Story 10)
-- ------------------------------------------------------------

CREATE TABLE Notifications (
    Id          BIGINT       NOT NULL AUTO_INCREMENT,
    UserId      INT          NOT NULL,
    Type        VARCHAR(50)  NOT NULL,   -- 'MESSAGE', 'FRIEND_REQUEST', 'MENTION', ...
    ReferenceId BIGINT           NULL,   -- z. B. MessageId oder FriendshipId
    IsRead      BOOLEAN      NOT NULL DEFAULT FALSE,
    CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
);

-- Benutzereinstellungen für Benachrichtigungen
CREATE TABLE NotificationSettings (
    Id                  INT     NOT NULL AUTO_INCREMENT,
    UserId              INT     NOT NULL,
    ServerId            INT         NULL,  -- NULL = globale Einstellung
    MuteAll             BOOLEAN NOT NULL DEFAULT FALSE,
    MuteMentions        BOOLEAN NOT NULL DEFAULT FALSE,
    MuteDirectMessages  BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (Id),
    UNIQUE (UserId, ServerId),
    FOREIGN KEY (UserId)   REFERENCES Users(Id)   ON DELETE CASCADE,
    FOREIGN KEY (ServerId) REFERENCES Servers(Id) ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 12. REFRESH TOKENS (JWT-Verwaltung)
-- ------------------------------------------------------------

CREATE TABLE RefreshTokens (
    Id          INT          NOT NULL AUTO_INCREMENT,
    UserId      INT          NOT NULL,
    Token       VARCHAR(512) NOT NULL UNIQUE,
    ExpiresAt   DATETIME     NOT NULL,
    RevokedAt   DATETIME         NULL,
    CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Id),
    FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
);

-- ============================================================
--  INDIZES für häufige Abfragen
-- ============================================================

-- Nachrichten eines Kanals chronologisch abrufen
CREATE INDEX idx_messages_channel_created
    ON Messages (ChannelId, CreatedAt);

-- DM-Nachrichten einer Konversation
CREATE INDEX idx_dm_conversation_created
    ON DirectMessages (ConversationId, CreatedAt);

-- Ungelesene Benachrichtigungen eines Benutzers
CREATE INDEX idx_notifications_user_unread
    ON Notifications (UserId, IsRead);

-- Mitglieder eines Servers
CREATE INDEX idx_server_members_server
    ON ServerMembers (ServerId);

-- Freundschaften eines Benutzers
CREATE INDEX idx_friendships_receiver
    ON Friendships (ReceiverId, Status);

-- Kanäle eines Servers nach Position
CREATE INDEX idx_channels_server_position
    ON Channels (ServerId, Position);

-- ============================================================
--  BEISPIELDATEN (optional – zum Testen)
-- ============================================================

-- Benutzer
INSERT INTO Users (Username, DisplayName, Email, PasswordHash, Status, IsVerified)
VALUES
    ('admin',   'Administrator', 'admin@chronixcore.dev',  '$2b$12$examplehash1', 'Online',  TRUE),
    ('alice',   'Alice M.',      'alice@example.com',       '$2b$12$examplehash2', 'Online',  TRUE),
    ('bob',     'Bob K.',        'bob@example.com',         '$2b$12$examplehash3', 'Offline', TRUE);

-- Server
INSERT INTO Servers (OwnerId, Name, Description, IsPublic)
VALUES (1, 'Chronix HQ', 'Offizieller Entwicklungsserver', TRUE);

-- Standard-Rolle @everyone
INSERT INTO Roles (ServerId, Name, Position, IsDefault)
VALUES (1, '@everyone', 0, TRUE);

-- Admin-Rolle
INSERT INTO Roles (ServerId, Name, Color, Position)
VALUES (1, 'Admin', '#FF5733', 10);

-- Kanal
INSERT INTO Channels (ServerId, Name, Type, Position, Topic)
VALUES
    (1, 'allgemein',  'Text',  0, 'Allgemeine Diskussionen'),
    (1, 'entwicklung','Text',  1, 'Entwicklungsthemen'),
    (1, 'Lounge',     'Voice', 0, NULL);

-- Mitglieder
INSERT INTO ServerMembers (ServerId, UserId)
VALUES (1, 1), (1, 2), (1, 3);

-- Testnachricht
INSERT INTO Messages (ChannelId, AuthorId, Content)
VALUES (1, 2, 'Hallo! Willkommen bei Chronix Core 🎉');
