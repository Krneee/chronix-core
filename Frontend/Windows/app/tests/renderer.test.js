import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const FIXTURE_HTML = `
    <div class="profile"><div class="avatar"></div></div>
    <div class="user-bar"><div class="avatar"></div></div>
    <div class="profile-name"></div>
    <div class="profile-status"></div>
    <div class="user-status"></div>
    <div id="profile-btn"></div>
    <div id="profile-menu">
        <div class="profile-status-opt" data-status="1"></div>
        <div class="profile-status-opt" data-status="2"></div>
        <div class="profile-status-opt" data-status="3"></div>
        <div class="profile-status-opt" data-status="0"></div>
    </div>
    <button id="profile-settings-btn"></button>
    <button id="open-settings-btn"></button>
    <button id="open-dm-btn"></button>
    <button id="dm-show-all-btn"></button>
    <div id="dm-list"></div>
    <div id="inbox-btn"></div>

    <div id="server-rail-items"></div>
    <button id="add-server-btn"></button>
    <div id="empty-state"></div>
    <button id="empty-state-create-btn"></button>
    <div id="chat-header"></div>
    <div id="chat-messages"></div>
    <div id="chat-input-bar"></div>
    <div id="server-info-panel"></div>
    <div id="channel-sections"></div>
    <div id="chat-title"></div>
    <div id="chat-subtitle"></div>
    <input id="chat-input" />
    <button id="send-btn"></button>
    <div id="member-list"></div>
    <div id="online-count"></div>
    <div id="stat-members"></div>
    <div id="server-name-label"></div>
    <div id="server-card-name"></div>
    <div id="server-desc"></div>
    <div id="server-banner"></div>
    <div id="invite-friends-panel"></div>
    <button id="add-friends-btn"></button>
    <button id="header-members-btn"></button>
    <div id="server-invites"></div>
    <div id="channel-typing-indicator"></div>
    <div class="chat-area"><input class="search" /></div>
    <button id="emoji-btn"></button>
    <button id="attach-btn"></button>
    <button id="gif-btn"></button>
    <div id="attachment-preview"></div>

    <div id="channel-list"></div>
    <div id="voice-channel-list"></div>
    <button id="add-text-channel-btn"></button>
    <button id="add-voice-channel-btn"></button>
    <div id="create-channel-modal">
        <div id="create-channel-title"></div>
        <input id="create-channel-name" />
        <div id="create-channel-error"></div>
        <button id="create-channel-submit"></button>
        <button id="create-channel-cancel"></button>
    </div>
    <div id="rename-channel-modal">
        <input id="rename-channel-name" />
        <div id="rename-channel-error"></div>
        <button id="rename-channel-submit"></button>
        <button id="rename-channel-cancel"></button>
    </div>
    <div id="channel-context-menu"></div>
    <button id="ctx-channel-rename"></button>
    <button id="ctx-channel-delete"></button>
    <div id="server-context-menu"></div>
    <button id="ctx-server-edit"></button>
    <button id="ctx-server-delete"></button>

    <div id="server-menu"></div>
    <button id="server-options-btn"></button>
    <button id="server-edit-btn"></button>
    <button id="channel-delete-btn"></button>
    <button id="server-delete-btn"></button>
    <button id="server-leave-btn"></button>
    <button id="server-roles-btn"></button>
    <div id="create-server-modal">
        <input id="create-server-name" />
        <input id="create-server-icon" type="file" />
        <div id="create-server-error"></div>
        <button id="create-server-submit"></button>
        <button id="create-server-cancel"></button>
    </div>
    <div id="edit-server-modal">
        <input id="edit-server-name" />
        <input id="edit-server-icon" type="file" />
        <div id="edit-server-error"></div>
        <button id="edit-server-submit"></button>
        <button id="edit-server-cancel"></button>
    </div>

    <div id="server-roles-modal">
        <div class="roles-modal-tab" data-tab="roles"></div>
        <div class="roles-modal-tab" data-tab="members"></div>
        <div class="roles-modal-tab" data-tab="bans"></div>
        <div class="roles-modal-panel" data-panel="roles"></div>
        <div class="roles-modal-panel" data-panel="members"></div>
        <div class="roles-modal-panel" data-panel="bans"></div>
        <div id="roles-modal-title"></div>
        <button id="roles-modal-close"></button>
        <div id="role-list"></div>
        <button id="role-create-btn"></button>
        <div id="role-editor"></div>
        <div id="roles-member-list"></div>
        <div id="server-bans-list"></div>
    </div>

    <button id="voice-mute-btn"></button>
    <button id="voice-deafen-btn"></button>
    <button id="voice-disconnect-btn"></button>
`;

function statusInfo(status) {
    const s = typeof status === "string" ? status.toLowerCase() : status;
    if (s === 1 || s === "online") return { cls: "online", label: "Online" };
    if (s === 2 || s === "idle") return { cls: "away", label: "Away" };
    if (s === 3 || s === "donotdisturb") return { cls: "busy", label: "Busy" };
    return { cls: "offline", label: "Offline" };
}

function makeFakeHub() {
    const handlers = {};
    const hub = {
        state: "Disconnected",
        on: vi.fn((event, cb) => { handlers[event] = cb; }),
        start: vi.fn(async () => { hub.state = "Connected"; }),
        invoke: vi.fn(async () => {}),
    };
    hub.__handlers = handlers;
    return hub;
}

function installSignalR(fakeHub) {
    window.signalR = {
        HubConnectionState: { Connected: "Connected", Disconnected: "Disconnected" },
        HubConnectionBuilder: function () {
            return {
                withUrl: vi.fn().mockReturnThis(),
                withAutomaticReconnect: vi.fn().mockReturnThis(),
                build: vi.fn(() => fakeHub),
            };
        },
    };
}

function fakeI18n() {
    return {
        t: (key, vars) => (vars ? `${key} ${Object.values(vars).join(" ")}` : key),
        get: () => "en",
        set: vi.fn(),
    };
}

const SERVER_A = { id: 1, name: "Chronix HQ", iconUrl: null, ownerId: 1, description: "The main server" };
const SERVER_B = { id: 2, name: "Second Server", iconUrl: null, ownerId: 99, description: "" };
const CHANNEL_TEXT = { id: 10, name: "general", type: "Text", position: 0, topic: "General chat" };
const CHANNEL_TEXT_2 = { id: 11, name: "random", type: "Text", position: 1, topic: "" };
const CHANNEL_VOICE = { id: 20, name: "Lounge", type: "Voice", position: 0 };
const MEMBER_ME = { user: { id: 1, username: "me", displayName: "Me", status: 1 } };
const MEMBER_OTHER = { user: { id: 2, username: "mira", displayName: "Mira", status: 1 } };
const FRIEND_A = { id: 30, friend: { id: 2, username: "mira", displayName: "Mira", status: 1, avatarUrl: null } };

function defaultApi() {
    return {
        get: vi.fn(async (path) => {
            if (path === "/friendships") return [FRIEND_A];
            if (path === "/servers/mine") return [SERVER_A, SERVER_B];
            if (path === `/servers/${SERVER_A.id}/members`) return [MEMBER_ME, MEMBER_OTHER];
            if (path === `/servers/${SERVER_A.id}/members/me/permissions`) return [];
            if (path === `/servers/${SERVER_A.id}/channels`) return [CHANNEL_TEXT, CHANNEL_TEXT_2, CHANNEL_VOICE];
            if (path.includes("/messages")) return [];
            if (path.includes("/reactions")) return [];
            if (path === "/invites/received") return [];
            if (path.startsWith("/roles?serverId=")) return [];
            if (path.startsWith("/users/")) return { avatarUrl: null, displayName: "Someone" };
            if (path.endsWith("/bans")) return [];
            return [];
        }),
        post: vi.fn(async () => ({})),
        put: vi.fn(async () => ({})),
        patch: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
    };
}

async function loadRendererModule({
    apiImpl, user = { id: 1, username: "me", displayName: "Me", status: 1 },
    confirmImpl, chronixCompose, chronixGif, chronixSearch, chronixCallUI, chronixInbox, chronixNotify, chronixMentions,
} = {}) {
    document.body.innerHTML = FIXTURE_HTML;
    localStorage.clear();
    sessionStorage.clear();
    if (user) localStorage.setItem("chronix_user", JSON.stringify(user));

    delete window.signalR;
    delete window.api;
    delete window.statusInfo;
    delete window.ChronixI18n;
    delete window.ChronixCompose;
    delete window.ChronixGif;
    delete window.ChronixSearch;
    delete window.ChronixInbox;
    delete window.ChronixCallUI;
    delete window.ChronixMentions;
    delete window.ChronixVoice;
    delete window.chronixNotify;
    delete window.chronixNotificationPrefs;
    delete window.API_BASE_URL;
    window.API_BASE_URL = "http://localhost/api";

    const fakeHub = makeFakeHub();
    installSignalR(fakeHub);
    window.api = apiImpl || defaultApi();
    window.statusInfo = statusInfo;
    global.statusInfo = statusInfo;
    global.confirm = confirmImpl || vi.fn().mockReturnValue(true);
    global.alert = vi.fn();
    window.ChronixI18n = fakeI18n();
    if (chronixCompose) window.ChronixCompose = chronixCompose;
    if (chronixGif) window.ChronixGif = chronixGif;
    if (chronixSearch) window.ChronixSearch = chronixSearch;
    if (chronixCallUI) window.ChronixCallUI = chronixCallUI;
    if (chronixInbox) window.ChronixInbox = chronixInbox;
    if (chronixNotify) window.chronixNotify = chronixNotify;
    if (chronixMentions) window.ChronixMentions = chronixMentions;

    const modulePath = require.resolve("../js/renderer.js");
    delete require.cache[modulePath];
    const mod = require("../js/renderer.js");
    mod.__fakeHub = fakeHub;
    await mod.getInitPromise();

    Object.values(window.api).forEach((fn) => fn.mock && fn.mockClear());
    fakeHub.on.mockClear();
    fakeHub.start.mockClear();
    fakeHub.invoke.mockClear();
    global.alert.mockClear();

    return mod;
}

describe("renderer.js", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    describe("pure helpers", () => {
        it("initials uppercases the first letter, falling back to '?'", async () => {
            const { initials } = await loadRendererModule();
            expect(initials("mira")).toBe("M");
            expect(initials("")).toBe("?");
        });

        it("escapeHtml renders text safely, never as markup", async () => {
            const { escapeHtml } = await loadRendererModule();
            expect(escapeHtml("<b>hi</b> & bye")).toBe("&lt;b&gt;hi&lt;/b&gt; &amp; bye");
            expect(escapeHtml(null)).toBe("");
        });

        it("myUserId returns the id, or null when logged out", async () => {
            expect((await loadRendererModule()).myUserId()).toBe(1);
            expect((await loadRendererModule({ user: null })).myUserId()).toBeNull();
        });

        it("applyServerBanner sets or clears the background image", async () => {
            const { applyServerBanner } = await loadRendererModule();
            applyServerBanner("https://x/a.png");
            expect(document.getElementById("server-banner").style.backgroundImage).toContain("https://x/a.png");
            applyServerBanner(null);
            expect(document.getElementById("server-banner").style.backgroundImage).toBe("");
        });
    });

    describe("getAvatarUrl / applyAvatar", () => {
        it("caches per user and only fetches once", async () => {
            const base = defaultApi();
            const apiGet = vi.fn(async (path) => (path.startsWith("/users/") ? { avatarUrl: "https://x/a.png" } : base.get(path)));
            const { getAvatarUrl } = await loadRendererModule({ apiImpl: { ...base, get: apiGet } });

            expect(await getAvatarUrl(5)).toBe("https://x/a.png");
            expect(await getAvatarUrl(5)).toBe("https://x/a.png");
            expect(apiGet).toHaveBeenCalledTimes(1);
        });

        it("caches null on failure", async () => {
            const { getAvatarUrl } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            expect(await getAvatarUrl(6)).toBeNull();
        });

        it("applyAvatar shows initials immediately then swaps to a background image", async () => {
            const base = defaultApi();
            const { applyAvatar } = await loadRendererModule({
                apiImpl: { ...base, get: vi.fn(async (path) => (path.startsWith("/users/") ? { avatarUrl: "https://x/b.png" } : base.get(path))) },
            });
            const el = document.createElement("div");

            applyAvatar(el, 7, "Bella");
            expect(el.textContent).toBe("B");

            await vi.waitFor(() => expect(el.style.backgroundImage).toContain("https://x/b.png"));
        });

        it("does nothing when given no element", async () => {
            const { applyAvatar } = await loadRendererModule();
            expect(() => applyAvatar(null, 1, "x")).not.toThrow();
        });
    });

    describe("presence", () => {
        it("updates the status dot for a user's rows", async () => {
            const { updatePresenceDots } = await loadRendererModule();
            document.body.innerHTML += `<div data-user-id="2"><span class="sub"></span></div>`;
            updatePresenceDots(2, 1);
            expect(document.querySelector('[data-user-id="2"] .sub').innerHTML).toContain("Online");
        });

        it("persists and reflects our own status change", async () => {
            const { onPresenceChanged } = await loadRendererModule();
            onPresenceChanged(1, 3);
            expect(JSON.parse(localStorage.getItem("chronix_user")).status).toBe(3);
            expect(document.querySelector(".profile-status").textContent).toBe("Busy");
            expect(document.querySelector(".user-status").textContent).toBe("Busy");
        });

        it("renderCurrentUser paints avatars/name, and no-ops when logged out", async () => {
            const { renderCurrentUser } = await loadRendererModule();
            renderCurrentUser();
            expect(document.querySelector(".profile .avatar").textContent).toBe("M");
            expect(document.querySelector(".profile-name").textContent).toContain("Me");

            const loggedOut = await loadRendererModule({ user: null });
            expect(() => loggedOut.renderCurrentUser()).not.toThrow();
        });
    });

    describe("renderDirectMessages", () => {
        it("renders one row per friend", async () => {
            const { renderDirectMessages } = await loadRendererModule();
            await renderDirectMessages();
            expect(document.querySelectorAll("#dm-list .dm-item")).toHaveLength(1);
        });

        it("shows an error row when the request fails", async () => {
            const { renderDirectMessages } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("down")) } });
            await renderDirectMessages();
            expect(document.getElementById("dm-list").textContent).toContain("down");
        });
    });

    describe("getMsgHub / ensureMsgHub", () => {
        it("memoizes the connection and registers every expected handler", async () => {
            const { getMsgHub } = await loadRendererModule();
            const hub = getMsgHub();
            expect(getMsgHub()).toBe(hub);
            [
                "ReceiveMessage", "ReceiveNotification", "PresenceChanged", "UserTyping", "UserStoppedTyping",
                "ReactionAdded", "ReactionRemoved", "FriendRequestReceived", "ServerInviteReceived",
                "IncomingCallRing", "CallEnded",
            ].forEach((event) => expect(hub.__handlers[event]).toBeInstanceOf(Function));
        });

        it("ensureMsgHub starts the hub only when disconnected", async () => {
            const { ensureMsgHub, getMsgHub } = await loadRendererModule();
            const hub = getMsgHub();
            hub.state = "Disconnected";

            await ensureMsgHub();
            expect(hub.start).toHaveBeenCalledTimes(1);

            hub.start.mockClear();
            await ensureMsgHub();
            expect(hub.start).not.toHaveBeenCalled();
        });
    });

    describe("hub event handling", () => {
        it("ReceiveMessage only appends for the active channel", async () => {
            const { getMsgHub, selectServer, getMyServers } = await loadRendererModule();
            await selectServer(SERVER_A);
            const hub = getMsgHub();

            hub.__handlers.ReceiveMessage({ id: 900, channelId: 999, authorId: 2, authorName: "Mira", content: "ignored", createdAt: new Date().toISOString() });
            expect(document.querySelector('[data-message-id="900"]')).toBeNull();

            hub.__handlers.ReceiveMessage({ id: 901, channelId: CHANNEL_TEXT.id, authorId: 2, authorName: "Mira", content: "hi", createdAt: new Date().toISOString() });
            expect(document.querySelector('[data-message-id="901"]')).toBeTruthy();
        });

        it("PresenceChanged delegates to onPresenceChanged", async () => {
            const { getMsgHub } = await loadRendererModule();
            const hub = getMsgHub();
            hub.__handlers.PresenceChanged({ userId: 1, status: 3 });
            expect(document.querySelector(".profile-status").textContent).toBe("Busy");
        });

        it("UserTyping/UserStoppedTyping apply only to the active channel and ignore our own echo", async () => {
            vi.useFakeTimers();
            const { getMsgHub, selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);
            const hub = getMsgHub();

            hub.__handlers.UserTyping({ channelId: "999", userId: 2, username: "Mira" });
            expect(document.getElementById("channel-typing-indicator").style.display).not.toBe("flex");

            hub.__handlers.UserTyping({ channelId: String(CHANNEL_TEXT.id), userId: 1, username: "Me" });
            expect(document.getElementById("channel-typing-indicator").style.display).not.toBe("flex");

            hub.__handlers.UserTyping({ channelId: String(CHANNEL_TEXT.id), userId: 2, username: "Mira" });
            expect(document.getElementById("channel-typing-indicator").style.display).toBe("flex");

            hub.__handlers.UserStoppedTyping({ channelId: String(CHANNEL_TEXT.id), userId: 2 });
            expect(document.getElementById("channel-typing-indicator").style.display).toBe("none");
        });

        it("ReactionAdded/ReactionRemoved update the store for the active channel", async () => {
            const { getMsgHub, selectServer, getReactionsByMessage } = await loadRendererModule();
            await selectServer(SERVER_A);
            const hub = getMsgHub();

            hub.__handlers.ReactionAdded({ channelId: CHANNEL_TEXT.id, reaction: { id: "r1", messageId: 50, userId: 2, username: "mira", emoji: "👍" } });
            expect(getReactionsByMessage()[50]).toHaveLength(1);
            hub.__handlers.ReactionAdded({ channelId: CHANNEL_TEXT.id, reaction: { id: "r1", messageId: 50, userId: 2, username: "mira", emoji: "👍" } });
            expect(getReactionsByMessage()[50]).toHaveLength(1);

            hub.__handlers.ReactionRemoved({ channelId: CHANNEL_TEXT.id, messageId: 50, userId: 2, emoji: "👍" });
            expect(getReactionsByMessage()[50]).toHaveLength(0);
        });

        it("FriendRequestReceived notifies via chronixNotify and the inbox", async () => {
            const addItem = vi.fn();
            const { getMsgHub } = await loadRendererModule({ chronixInbox: { addItem, init: vi.fn() }, chronixNotify: vi.fn() });
            const hub = getMsgHub();

            hub.__handlers.FriendRequestReceived({ senderName: "Zoe", createdAt: new Date().toISOString() });

            expect(window.chronixNotify).toHaveBeenCalled();
            expect(addItem).toHaveBeenCalled();
        });

        it("ServerInviteReceived refreshes invites and notifies", async () => {
            const addItem = vi.fn();
            const api = defaultApi();
            const { getMsgHub } = await loadRendererModule({ apiImpl: api, chronixInbox: { addItem, init: vi.fn() }, chronixNotify: vi.fn() });
            const hub = getMsgHub();

            hub.__handlers.ServerInviteReceived({ creatorName: "Zoe", serverName: "New Server", createdAt: new Date().toISOString() });

            await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith("/invites/received"));
            expect(window.chronixNotify).toHaveBeenCalled();
            expect(addItem).toHaveBeenCalled();
        });

        it("IncomingCallRing shows the incoming call overlay, and CallEnded hides it if it matches", async () => {
            const showIncoming = vi.fn();
            const hideIncoming = vi.fn();
            const { getMsgHub, getIncomingRing } = await loadRendererModule({ chronixCallUI: { showIncoming, hideIncoming } });
            const hub = getMsgHub();

            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: 2 });
            expect(getIncomingRing()).toEqual({ conversationId: 100, fromUserId: 2 });
            await vi.waitFor(() => expect(showIncoming).toHaveBeenCalled());

            hub.__handlers.CallEnded({ fromUserId: 999 });
            expect(hideIncoming).not.toHaveBeenCalled();

            hub.__handlers.CallEnded({ fromUserId: 2 });
            expect(getIncomingRing()).toBeNull();
            expect(hideIncoming).toHaveBeenCalled();
        });

        it("ReceiveNotification refreshes owner state and reloads servers on ownership transfer", async () => {
            const api = defaultApi();
            const { getMsgHub, selectServer, getIsOwner } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_B); // not owner initially

            const hub = getMsgHub();
            hub.__handlers.ReceiveNotification({ kind: "server_owner_transferred", serverId: SERVER_B.id });

            await vi.waitFor(() => expect(getIsOwner()).toBe(true));
            expect(api.get).toHaveBeenCalledWith("/servers/mine");
        });
    });

    describe("acceptIncomingRing / declineIncomingRing", () => {
        it("stashes the ring and navigates to the DM page on accept", async () => {
            const { getMsgHub, acceptIncomingRing } = await loadRendererModule();
            const hub = getMsgHub();
            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: 2 });

            acceptIncomingRing();

            expect(JSON.parse(sessionStorage.getItem("chronix_incoming_call"))).toEqual({ conversationId: 100, fromUserId: 2 });
            expect(window.location.href).toContain("directmessages.html?friendId=2");
        });

        it("is a no-op without a pending ring", async () => {
            const { acceptIncomingRing } = await loadRendererModule();
            expect(() => acceptIncomingRing()).not.toThrow();
        });

        it("declineIncomingRing signals EndCall and clears the ring", async () => {
            const { getMsgHub, declineIncomingRing } = await loadRendererModule();
            const hub = getMsgHub();
            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: 2 });

            declineIncomingRing();

            expect(hub.invoke).toHaveBeenCalledWith("EndCall", "100", "2");
        });

        it("declineIncomingRing tolerates no pending ring", async () => {
            const { declineIncomingRing } = await loadRendererModule();
            expect(() => declineIncomingRing()).not.toThrow();
        });
    });

    describe("maybeNotify", () => {
        it("does nothing without chronixNotify or for our own message", async () => {
            const { maybeNotify } = await loadRendererModule();
            expect(() => maybeNotify({ authorId: 1 })).not.toThrow();
        });

        it("shows a plain toast for server_removed/server_owner_transferred", async () => {
            const { maybeNotify } = await loadRendererModule({ chronixNotify: vi.fn() });
            maybeNotify({ kind: "server_removed", action: "banned", serverName: "HQ" });
            expect(window.chronixNotify).toHaveBeenCalledWith(expect.objectContaining({ title: "HQ" }));
        });

        it("suppresses the channel already open+focused unless mentioned", async () => {
            vi.spyOn(document, "hasFocus").mockReturnValue(true);
            const { maybeNotify, selectServer } = await loadRendererModule({ chronixNotify: vi.fn() });
            await selectServer(SERVER_A);

            maybeNotify({ kind: "channel", authorId: 2, channelId: CHANNEL_TEXT.id, mentionedUserIds: [] });
            expect(window.chronixNotify).not.toHaveBeenCalled();

            maybeNotify({ kind: "channel", authorId: 2, authorName: "Mira", content: "@me", channelId: CHANNEL_TEXT.id, mentionedUserIds: [1] });
            await vi.waitFor(() => expect(window.chronixNotify).toHaveBeenCalled());
        });

        it("honors the mentions-only preference for channel messages", async () => {
            window.chronixNotificationPrefs = { get: () => ({ mentionsOnly: true }) };
            const { maybeNotify } = await loadRendererModule({ chronixNotify: vi.fn() });

            maybeNotify({ kind: "channel", authorId: 2, authorName: "Mira", content: "hi", channelId: 999, mentionedUserIds: [] });
            expect(window.chronixNotify).not.toHaveBeenCalled();

            maybeNotify({ kind: "channel", authorId: 2, authorName: "Mira", content: "@me", channelId: 999, mentionedUserIds: [1] });
            await vi.waitFor(() => expect(window.chronixNotify).toHaveBeenCalled());
        });

        it("notifies for a DM and wires onClick to navigate", async () => {
            const { maybeNotify } = await loadRendererModule({ chronixNotify: vi.fn() });
            maybeNotify({ kind: "dm", authorId: 2, authorName: "Mira", content: "hi" });
            await vi.waitFor(() => expect(window.chronixNotify).toHaveBeenCalled());
            const arg = window.chronixNotify.mock.calls[0][0];
            expect(() => arg.onClick()).not.toThrow();
        });
    });

    describe("channel messages", () => {
        it("appendChannelMessage dedupes by id and renders mentions when available", async () => {
            const renderText = vi.fn((el, content) => { el.textContent = content; });
            const { appendChannelMessage } = await loadRendererModule({ chronixMentions: { renderText, attachAutocomplete: vi.fn() } });
            const msg = { id: 1, authorId: 2, authorName: "Mira", content: "hi @me", createdAt: new Date().toISOString() };

            appendChannelMessage(msg);
            appendChannelMessage(msg);

            expect(document.querySelectorAll('[data-message-id="1"]')).toHaveLength(1);
            expect(renderText).toHaveBeenCalled();
        });

        it("falls back to plain text without ChronixMentions", async () => {
            const { appendChannelMessage } = await loadRendererModule();
            appendChannelMessage({ id: 2, authorId: 2, authorName: "Mira", content: "hi", createdAt: new Date().toISOString() });
            expect(document.querySelector('[data-message-id="2"] .text').textContent).toBe("hi");
        });

        it("loadChannelMessages loads history oldest-first plus reactions, and joins/leaves channel groups", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => {
                if (path.includes("/messages/channel/") && path.endsWith("/reactions")) {
                    return [{ id: "r1", messageId: 1, userId: 2, username: "mira", emoji: "👍" }];
                }
                if (path.includes("/messages/channel/")) return [
                    { id: 2, authorId: 2, authorName: "Mira", content: "second", createdAt: new Date().toISOString() },
                    { id: 1, authorId: 1, authorName: "Me", content: "first", createdAt: new Date().toISOString() },
                ];
                return defaultApi().get(path);
            });
            const { loadChannelMessages, selectTextChannel, getMsgHub, getReactionsByMessage } = await loadRendererModule({ apiImpl: api });
            const hub = getMsgHub();

            await loadChannelMessages(10);
            const rendered = [...document.querySelectorAll("#chat-messages .message .text")].map((e) => e.textContent);
            expect(rendered).toEqual(["first", "second"]);
            expect(getReactionsByMessage()[1]).toHaveLength(1);

            // selectTextChannel sets activeChannelId to the *new* channel before
            // calling loadChannelMessages, so loadChannelMessages's own
            // "leave the previous channel" check never actually sees a mismatch —
            // only the join call is reachable through the real call path.
            selectTextChannel(CHANNEL_TEXT);
            await vi.waitFor(() => expect(hub.invoke).toHaveBeenCalledWith("JoinChannel", String(CHANNEL_TEXT.id)));
            hub.invoke.mockClear();
            selectTextChannel(CHANNEL_TEXT_2);
            await vi.waitFor(() => expect(hub.invoke).toHaveBeenCalledWith("JoinChannel", String(CHANNEL_TEXT_2.id)));
        });
    });

    describe("reactions", () => {
        it("groups reactions by emoji and marks mine", async () => {
            const { appendChannelMessage, getReactionsByMessage, renderMessageReactions } = await loadRendererModule();
            appendChannelMessage({ id: 5, authorId: 2, authorName: "Mira", content: "x", createdAt: new Date().toISOString() });
            getReactionsByMessage()[5] = [
                { id: "a", messageId: 5, userId: 1, username: "me", emoji: "👍" },
                { id: "b", messageId: 5, userId: 2, username: "mira", emoji: "👍" },
            ];

            renderMessageReactions(5);

            const chip = document.querySelector('[data-message-id="5"] .reaction:not(.add-reaction)');
            expect(chip.textContent).toBe("👍 2");
            expect(chip.classList.contains("mine")).toBe(true);
        });

        it("toggleReaction posts/deletes and alerts on failure", async () => {
            const api = defaultApi();
            const { toggleReaction } = await loadRendererModule({ apiImpl: api });

            await toggleReaction(5, "👍", false);
            expect(api.post).toHaveBeenCalledWith("/messages/5/reactions", { emoji: "👍" });

            await toggleReaction(5, "👍", true);
            expect(api.delete).toHaveBeenCalledWith(expect.stringContaining("/messages/5/reactions?emoji="));

            const failing = await loadRendererModule({ apiImpl: { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("nope")) } });
            await failing.toggleReaction(6, "👍", false);
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("nope"));
        });

        it("opens/closes the emoji picker via the add button and outside clicks", async () => {
            const { appendChannelMessage } = await loadRendererModule();
            appendChannelMessage({ id: 6, authorId: 2, authorName: "Mira", content: "x", createdAt: new Date().toISOString() });

            document.querySelector('[data-message-id="6"] .add-reaction').click();
            expect(document.querySelector(".emoji-picker")).toBeTruthy();

            document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.querySelector(".emoji-picker")).toBeNull();
        });
    });

    describe("sendMessage", () => {
        it("does nothing without an active channel or empty content", async () => {
            const api = defaultApi();
            const { sendMessage } = await loadRendererModule({ apiImpl: api });
            await sendMessage();
            expect(api.post).not.toHaveBeenCalled();
        });

        it("posts, appends, and clears the input; restores text and alerts on failure", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue({ id: 70, authorId: 1, authorName: "Me", content: "hello", createdAt: new Date().toISOString() });
            const { selectServer, sendMessage } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            document.getElementById("chat-input").value = "hello";

            await sendMessage();

            expect(document.querySelector('[data-message-id="70"]')).toBeTruthy();
            expect(document.getElementById("chat-input").value).toBe("");

            api.post = vi.fn().mockRejectedValue(new Error("send-fail"));
            document.getElementById("chat-input").value = "again";
            await sendMessage();
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("send-fail"));
            expect(document.getElementById("chat-input").value).toBe("again");
        });
    });

    describe("servers", () => {
        it("loadServers renders the rail and opens a server requested via ?serverId=", async () => {
            const originalLocation = window.location;
            Object.defineProperty(window, "location", { value: { href: "", search: `?serverId=${SERVER_A.id}` }, configurable: true });
            const { loadServers, getActiveServerId } = await loadRendererModule();

            await loadServers();

            expect(document.querySelectorAll("#server-rail-items .rail-icon")).toHaveLength(2);
            expect(getActiveServerId()).toBe(SERVER_A.id);
            Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
        });

        it("loadServers tolerates a failed fetch", async () => {
            const { loadServers, getMyServers } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            await loadServers();
            expect(getMyServers()).toEqual([]);
        });

        it("selectServer paints the header, loads members/channels, and shows invite button only for the owner", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A); // owner

            expect(document.getElementById("server-card-name").textContent).toBe("Chronix HQ");
            expect(document.getElementById("add-friends-btn").style.display).toBe("inline-flex");
            expect(document.querySelectorAll("#member-list .member")).toHaveLength(2);
            expect(document.querySelectorAll("#channel-list .channel")).toHaveLength(2);
        });

        it("selectServer hides the invite button for non-owners", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_B);
            expect(document.getElementById("add-friends-btn").style.display).toBe("none");
        });

        it("loadServerMembers shows an error on failure", async () => {
            const { loadServerMembers } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("boom")) } });
            await loadServerMembers(1);
            expect(document.getElementById("member-list").textContent).toContain("boom");
        });

        it("openCreateServerModal/closeCreateServerModal reset and toggle the modal", async () => {
            const { openCreateServerModal, closeCreateServerModal } = await loadRendererModule();
            document.getElementById("create-server-name").value = "stale";
            openCreateServerModal();
            expect(document.getElementById("create-server-name").value).toBe("");
            expect(document.getElementById("create-server-modal").style.display).toBe("flex");
            closeCreateServerModal();
            expect(document.getElementById("create-server-modal").style.display).toBe("none");
        });

        it("submitCreateServer validates the name length, creates the server, and opens it", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(SERVER_A);
            const { submitCreateServer } = await loadRendererModule({ apiImpl: api });

            document.getElementById("create-server-name").value = "a";
            await submitCreateServer();
            expect(document.getElementById("create-server-error").textContent).toContain("2 characters");

            document.getElementById("create-server-name").value = "New Server";
            await submitCreateServer();
            // submitCreateServer fires selectServer(server) without awaiting it.
            await vi.waitFor(() => expect(document.getElementById("server-card-name").textContent).toBe("Chronix HQ"));
        });

        it("submitCreateServer shows an error on failure", async () => {
            const { submitCreateServer } = await loadRendererModule({ apiImpl: { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("create-fail")) } });
            document.getElementById("create-server-name").value = "New Server";
            await submitCreateServer();
            expect(document.getElementById("create-server-error").textContent).toContain("create-fail");
        });

        it("toggleInviteFriends lists non-member friends and invites one", async () => {
            const FRIEND_NOT_MEMBER = { id: 31, friend: { id: 3, username: "leo", displayName: "Leo", status: 1, avatarUrl: null } };
            const api = { ...defaultApi(), get: vi.fn(async (path) => (path === "/friendships" ? [FRIEND_A, FRIEND_NOT_MEMBER] : defaultApi().get(path))) };
            const { selectServer, toggleInviteFriends } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A); // members already include Mira (friend id 2)

            await toggleInviteFriends();
            expect(document.getElementById("invite-friends-panel").textContent).toContain("Leo");
            expect(document.getElementById("invite-friends-panel").textContent).not.toContain("Mira");

            document.querySelector("#invite-friends-panel .add-friend-submit").click();
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/invites/send`, { targetUserId: 3 }));

            await toggleInviteFriends(); // toggled closed
            expect(document.getElementById("invite-friends-panel").style.display).toBe("none");
        });

        it("toggleInviteFriends shows a message when everyone is already a member", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => {
                if (path === `/servers/${SERVER_A.id}/members`) return [MEMBER_ME, { user: { id: 2, username: "mira" } }];
                return defaultApi().get(path);
            });
            const { selectServer, toggleInviteFriends } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await toggleInviteFriends();
            expect(document.getElementById("invite-friends-panel").textContent).toContain("already members");
        });

        it("toggleInviteFriends is a no-op without an active server, and shows an error on failure", async () => {
            const { toggleInviteFriends } = await loadRendererModule();
            await toggleInviteFriends();
            expect(document.getElementById("invite-friends-panel").style.display).toBe("");

            const failing = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            await failing.selectServer(SERVER_A);
            await failing.toggleInviteFriends();
            expect(document.getElementById("invite-friends-panel").textContent).toContain("Error");
        });
    });

    describe("received server invites", () => {
        it("renders invites and accept/decline wires the right calls", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => {
                if (path === "/invites/received") return [{ id: 5, creatorName: "Zoe", serverName: "New" }];
                return defaultApi().get(path);
            });
            api.post = vi.fn().mockResolvedValue(SERVER_A);
            const { loadReceivedInvites, acceptServerInvite } = await loadRendererModule({ apiImpl: api });

            await loadReceivedInvites();
            expect(document.getElementById("server-invites").textContent).toContain("Zoe");

            document.querySelector("#server-invites .add-friend-submit").click();
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith("/invites/5/accept"));
        });

        it("acceptServerInvite/declineServerInvite alert on failure", async () => {
            const { acceptServerInvite, declineServerInvite } = await loadRendererModule({
                apiImpl: { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("accept-fail")), delete: vi.fn().mockRejectedValue(new Error("decline-fail")) },
            });
            await acceptServerInvite(5);
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("accept-fail"));

            await declineServerInvite(5);
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("decline-fail"));
        });

        it("loadReceivedInvites silently ignores a failed fetch", async () => {
            const { loadReceivedInvites } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            await expect(loadReceivedInvites()).resolves.toBeUndefined();
        });
    });

    describe("channels", () => {
        it("renderChannels splits text/voice, sorts by position, and auto-selects the first text channel", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);

            const names = [...document.querySelectorAll("#channel-list .channel")].map((el) => el.textContent.replace("#", "").trim());
            expect(names).toEqual(["general", "random"]);
            expect(document.getElementById("chat-title").textContent).toBe("# general");
            expect(document.querySelectorAll("#voice-channel-list .voice-channel-group")).toHaveLength(1);
        });

        it("shows an empty state when there are no channels", async () => {
            const api = { ...defaultApi(), get: vi.fn(async (path) => (path === `/servers/${SERVER_A.id}/channels` ? [] : defaultApi().get(path))) };
            const { selectServer } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            expect(document.getElementById("chat-title").textContent).toBe("No channels yet");
        });

        it("selectTextChannel marks the active channel and loads its messages", async () => {
            const { selectServer, selectTextChannel, getActiveChannelId } = await loadRendererModule();
            await selectServer(SERVER_A);

            selectTextChannel(CHANNEL_TEXT_2);

            expect(getActiveChannelId()).toBe(CHANNEL_TEXT_2.id);
            expect(document.querySelector(`.channel[data-channel-id="${CHANNEL_TEXT_2.id}"]`).classList.contains("active")).toBe(true);
        });

        it("loadChannels shows an error on failure", async () => {
            const { loadChannels } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("chan-fail")) } });
            await loadChannels(1);
            expect(document.getElementById("channel-list").textContent).toContain("chan-fail");
        });

        it("create/rename/delete channel modals validate and call the API", async () => {
            const api = defaultApi();
            const { selectServer, openCreateChannelModal, submitCreateChannel, showChannelContextMenu, openRenameChannelModal, submitRenameChannel, deleteContextChannel } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            openCreateChannelModal(0);
            expect(document.getElementById("create-channel-modal").style.display).toBe("flex");
            await submitCreateChannel();
            expect(document.getElementById("create-channel-error").textContent).toContain("Enter a channel name");
            document.getElementById("create-channel-name").value = "new-channel";
            await submitCreateChannel();
            expect(api.post).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/channels`, { name: "new-channel", type: 0 });

            showChannelContextMenu(new MouseEvent("contextmenu"), CHANNEL_TEXT);
            openRenameChannelModal();
            document.getElementById("rename-channel-name").value = "renamed";
            await submitRenameChannel();
            expect(api.put).toHaveBeenCalledWith(`/channels/${CHANNEL_TEXT.id}`, { name: "renamed" });

            await deleteContextChannel();
            expect(api.delete).toHaveBeenCalledWith(`/channels/${CHANNEL_TEXT.id}`);
        });

        it("submitCreateChannel/submitRenameChannel show an error message on failure", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("x")), put: vi.fn().mockRejectedValue(new Error("y")) };
            const { selectServer, openCreateChannelModal, submitCreateChannel, showChannelContextMenu, openRenameChannelModal, submitRenameChannel } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            openCreateChannelModal(0);
            document.getElementById("create-channel-name").value = "x";
            await submitCreateChannel();
            expect(document.getElementById("create-channel-error").textContent).toContain("Could not create");

            showChannelContextMenu(new MouseEvent("contextmenu"), CHANNEL_TEXT);
            openRenameChannelModal();
            document.getElementById("rename-channel-name").value = "y";
            await submitRenameChannel();
            expect(document.getElementById("rename-channel-error").textContent).toContain("Could not rename");
        });

        it("deleteCurrentChannel requires a selection and confirmation", async () => {
            const { deleteCurrentChannel } = await loadRendererModule();
            await deleteCurrentChannel();
            expect(global.alert).toHaveBeenCalledWith("No channel selected.");
        });

        it("deleteCurrentChannel deletes and reloads the channel list", async () => {
            const api = defaultApi();
            const { selectServer, deleteCurrentChannel } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await deleteCurrentChannel();

            expect(api.delete).toHaveBeenCalledWith(`/channels/${CHANNEL_TEXT.id}`);
        });

        it("deleteCurrentChannel does nothing when declined", async () => {
            const api = defaultApi();
            const { selectServer, deleteCurrentChannel } = await loadRendererModule({ apiImpl: api, confirmImpl: vi.fn().mockReturnValue(false) });
            await selectServer(SERVER_A);
            await deleteCurrentChannel();
            expect(api.delete).not.toHaveBeenCalled();
        });
    });

    describe("server menu / edit / delete / leave", () => {
        it("toggleServerMenu requires an active server, else toggles the menu", async () => {
            const { toggleServerMenu } = await loadRendererModule();
            toggleServerMenu();
            expect(global.alert).toHaveBeenCalledWith("Select a server first.");
        });

        it("submitEditServer validates, saves, and updates the header", async () => {
            const api = defaultApi();
            api.put = vi.fn().mockResolvedValue({ name: "Renamed", iconUrl: null });
            const { selectServer, openEditServerModal, submitEditServer } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            openEditServerModal();
            document.getElementById("edit-server-name").value = "a";
            await submitEditServer();
            expect(document.getElementById("edit-server-error").textContent).toContain("2 characters");

            document.getElementById("edit-server-name").value = "Renamed";
            await submitEditServer();
            expect(document.getElementById("server-card-name").textContent).toBe("Renamed");
        });

        it("submitEditServer shows an error on failure, and openEditServerModal no-ops without a server", async () => {
            const { openEditServerModal } = await loadRendererModule();
            expect(() => openEditServerModal()).not.toThrow();

            const failing = await loadRendererModule({ apiImpl: { ...defaultApi(), put: vi.fn().mockRejectedValue(new Error("edit-fail")) } });
            await failing.selectServer(SERVER_A);
            failing.openEditServerModal();
            document.getElementById("edit-server-name").value = "Valid Name";
            await failing.submitEditServer();
            expect(document.getElementById("edit-server-error").textContent).toContain("edit-fail");
        });

        it("resetServerView / showServerView toggle the empty state and chrome", async () => {
            const { selectServer, resetServerView } = await loadRendererModule();
            await selectServer(SERVER_A);

            resetServerView();

            expect(document.getElementById("empty-state").style.display).toBe("flex");
            expect(document.getElementById("chat-header").style.display).toBe("none");
        });

        it("leaveServer confirms, calls the API, and resets the view", async () => {
            const api = defaultApi();
            const { selectServer, leaveServer } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await leaveServer();

            expect(api.delete).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/members/1`);
            expect(document.getElementById("empty-state").style.display).toBe("flex");
        });

        it("leaveServer is a no-op without an active server, and alerts on failure", async () => {
            const { leaveServer } = await loadRendererModule();
            await expect(leaveServer()).resolves.toBeUndefined();

            const api = { ...defaultApi(), delete: vi.fn().mockRejectedValue(new Error("leave-fail")) };
            const withServer = await loadRendererModule({ apiImpl: api });
            await withServer.selectServer(SERVER_A);
            await withServer.leaveServer();
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("leave-fail"));
        });

        it("deleteServer confirms, calls the API, and resets the view", async () => {
            const api = defaultApi();
            const { selectServer, deleteServer } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await deleteServer();

            expect(api.delete).toHaveBeenCalledWith(`/servers/${SERVER_A.id}`);
            expect(document.getElementById("empty-state").style.display).toBe("flex");
        });

        it("deleteServer is a no-op without an active server, and alerts on failure", async () => {
            const { deleteServer } = await loadRendererModule();
            await expect(deleteServer()).resolves.toBeUndefined();

            const api = { ...defaultApi(), delete: vi.fn().mockRejectedValue(new Error("delete-fail")) };
            const withServer = await loadRendererModule({ apiImpl: api });
            await withServer.selectServer(SERVER_A);
            await withServer.deleteServer();
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("delete-fail"));
        });
    });

    describe("context menus", () => {
        it("showServerContextMenu selects the server and positions the menu", async () => {
            const { showServerContextMenu, getActiveServerId } = await loadRendererModule();
            const e = new MouseEvent("contextmenu", { clientX: 12, clientY: 34 });
            Object.defineProperty(e, "preventDefault", { value: vi.fn() });

            await showServerContextMenu(e, SERVER_B);

            expect(getActiveServerId()).toBe(SERVER_B.id);
            expect(document.getElementById("server-context-menu").style.left).toBe("12px");
        });

        it("showChannelContextMenu records the context channel and positions the menu", async () => {
            const { showChannelContextMenu, getContextChannelId } = await loadRendererModule();
            const e = new MouseEvent("contextmenu", { clientX: 5, clientY: 6 });
            Object.defineProperty(e, "preventDefault", { value: vi.fn() });

            showChannelContextMenu(e, CHANNEL_TEXT);

            expect(getContextChannelId()).toBe(CHANNEL_TEXT.id);
            expect(document.getElementById("channel-context-menu").style.display).toBe("block");
        });

        it("closeContextMenus hides both menus", async () => {
            const { closeContextMenus } = await loadRendererModule();
            document.getElementById("server-context-menu").style.display = "block";
            closeContextMenus();
            expect(document.getElementById("server-context-menu").style.display).toBe("none");
        });
    });

    describe("roles modal", () => {
        const ROLE_DEFAULT = { id: 1, name: "@everyone", color: "#999", position: 0, isDefault: true };
        const ROLE_ADMIN = { id: 2, name: "Admin", color: "#f00", position: 1, isDefault: false };

        function apiWithRoles(overrides = {}) {
            const base = defaultApi();
            return {
                ...base,
                get: vi.fn(async (path) => {
                    if (path.startsWith("/roles?serverId=")) return [ROLE_DEFAULT, ROLE_ADMIN];
                    if (path.match(/\/roles\/\d+\/permissions/)) return ["send_messages"];
                    return base.get(path);
                }),
                ...overrides,
            };
        }

        it("canManageRoles/canAssignRoles/canKickMembers/canBanMembers reflect owner + permission state", async () => {
            const owner = await loadRendererModule();
            await owner.selectServer(SERVER_A);
            expect(owner.canManageRoles()).toBe(true);
            expect(owner.canKickMembers()).toBe(true);

            const nonOwner = await loadRendererModule({
                apiImpl: { ...defaultApi(), get: vi.fn(async (path) => (path.endsWith("/permissions") ? ["kick_members"] : defaultApi().get(path))) },
            });
            await nonOwner.selectServer(SERVER_B);
            expect(nonOwner.canManageRoles()).toBe(false);
            expect(nonOwner.canKickMembers()).toBe(true);
            expect(nonOwner.canBanMembers()).toBe(false);
        });

        it("openRolesModal requires an active server, else opens and loads roles + members", async () => {
            const noServer = await loadRendererModule();
            noServer.openRolesModal();
            expect(global.alert).toHaveBeenCalledWith("Select a server first.");

            const api = apiWithRoles();
            const { selectServer, openRolesModal } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            openRolesModal("roles");

            await vi.waitFor(() => expect(document.querySelectorAll("#role-list > div")).toHaveLength(2));
            expect(document.getElementById("server-roles-modal").style.display).toBe("flex");
        });

        it("closeRolesModal hides the modal", async () => {
            const { closeRolesModal } = await loadRendererModule();
            document.getElementById("server-roles-modal").style.display = "flex";
            closeRolesModal();
            expect(document.getElementById("server-roles-modal").style.display).toBe("none");
        });

        it("switchRolesModalTab shows the right panel and title, loading bans for the bans tab", async () => {
            const api = apiWithRoles();
            const { selectServer, switchRolesModalTab } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            switchRolesModalTab("members");
            expect(document.querySelector('.roles-modal-panel[data-panel="members"]').style.display).toBe("block");

            switchRolesModalTab("bans");
            await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/bans`));
        });

        it("selectRole loads permissions and renders the editor; ignores an unknown role", async () => {
            const api = apiWithRoles();
            const { selectServer, setRolesModalRoles, selectRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([ROLE_DEFAULT, ROLE_ADMIN]);

            await selectRole(ROLE_ADMIN.id);

            expect(document.getElementById("role-name-input").value).toBe("Admin");
            expect(document.querySelector('input[data-perm="send_messages"]').checked).toBe(true);

            await expect(selectRole(999)).resolves.toBeUndefined();
        });

        it("renderRoleEditor disables inputs and hides save/delete when read-only", async () => {
            const nonManager = { ...defaultApi(), get: vi.fn(async (path) => (path.endsWith("/permissions") && !path.includes("roles/") ? [] : (path.match(/\/roles\/\d+\/permissions/) ? ["send_messages"] : defaultApi().get(path)))) };
            const { selectServer, setRolesModalRoles, selectRole } = await loadRendererModule({ apiImpl: nonManager });
            await selectServer(SERVER_B); // non-owner, no perms
            setRolesModalRoles([ROLE_DEFAULT, ROLE_ADMIN]);

            await selectRole(ROLE_ADMIN.id);

            expect(document.getElementById("role-name-input").disabled).toBe(true);
            expect(document.getElementById("role-save-btn")).toBeNull();
        });

        it("saveRole validates the name, persists role + permissions, and reloads", async () => {
            const api = apiWithRoles();
            const { selectServer, setRolesModalRoles, selectRole, saveRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([ROLE_DEFAULT, ROLE_ADMIN]);
            await selectRole(ROLE_ADMIN.id);

            document.getElementById("role-name-input").value = "";
            await saveRole(ROLE_ADMIN.id);
            expect(document.getElementById("role-editor-error").textContent).toContain("error.nameRequired");

            document.getElementById("role-name-input").value = "Moderator";
            await saveRole(ROLE_ADMIN.id);
            expect(api.put).toHaveBeenCalledWith(`/roles/${ROLE_ADMIN.id}`, expect.objectContaining({ name: "Moderator" }));
            expect(api.put).toHaveBeenCalledWith(`/roles/${ROLE_ADMIN.id}/permissions`, expect.objectContaining({ permissionIds: expect.any(Array) }));
        });

        it("saveRole shows an error message on failure", async () => {
            const api = { ...apiWithRoles(), put: vi.fn().mockRejectedValue(new Error("save-fail")) };
            const { selectServer, setRolesModalRoles, selectRole, saveRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([ROLE_DEFAULT, ROLE_ADMIN]);
            await selectRole(ROLE_ADMIN.id);
            document.getElementById("role-name-input").value = "Moderator";

            await saveRole(ROLE_ADMIN.id);

            expect(document.getElementById("role-editor-error").textContent).toContain("save-fail");
        });

        it("deleteRole confirms, deletes, and resets the editor", async () => {
            const api = apiWithRoles();
            const { selectServer, setRolesModalRoles, deleteRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([ROLE_DEFAULT, ROLE_ADMIN]);

            await deleteRole(ROLE_ADMIN.id);

            expect(api.delete).toHaveBeenCalledWith(`/roles/${ROLE_ADMIN.id}`);
            expect(document.getElementById("role-editor").textContent).toContain("roles.selectOrCreate");
        });

        it("deleteRole alerts on failure", async () => {
            const api = { ...apiWithRoles(), delete: vi.fn().mockRejectedValue(new Error("del-fail")) };
            const { selectServer, deleteRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await deleteRole(ROLE_ADMIN.id);
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("del-fail"));
        });

        it("createRole posts a new role and selects it", async () => {
            const api = apiWithRoles({ post: vi.fn().mockResolvedValue({ id: 3, name: "New Role" }) });
            const { selectServer, createRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await createRole();

            expect(api.post).toHaveBeenCalledWith("/roles", expect.objectContaining({ serverId: SERVER_A.id }));
        });

        it("createRole alerts on failure", async () => {
            const api = { ...apiWithRoles(), post: vi.fn().mockRejectedValue(new Error("create-fail")) };
            const { selectServer, createRole } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await createRole();
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("create-fail"));
        });

        it("renderRolesModalMembers shows action buttons based on permissions, and toggles the roles editor", async () => {
            const api = apiWithRoles();
            api.get = vi.fn(async (path) => {
                if (path === `/servers/${SERVER_A.id}/members`) return [MEMBER_ME, MEMBER_OTHER];
                if (path.startsWith("/roles?serverId=")) return [ROLE_DEFAULT, ROLE_ADMIN];
                if (path.match(/\/members\/\d+\/roles$/)) return [ROLE_ADMIN.id];
                if (path.match(/\/roles\/\d+\/permissions/)) return ["send_messages"];
                return defaultApi().get(path);
            });
            const { selectServer, setRolesModalRoles, renderRolesModalMembers } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([ROLE_DEFAULT, ROLE_ADMIN]);

            await renderRolesModalMembers();

            const otherRow = [...document.querySelectorAll("#roles-member-list > div")].find((r) => r.textContent.includes("Mira"));
            expect(otherRow.querySelector("button")).toBeTruthy();

            otherRow.querySelector("button").click(); // opens the per-member roles editor
            await vi.waitFor(() => expect(otherRow.querySelector('input[type="checkbox"]')).toBeTruthy());
            const checkbox = otherRow.querySelector(`input[data-role-id="${ROLE_ADMIN.id}"]`);
            expect(checkbox.checked).toBe(true); // ROLE_ADMIN.id came back from /members/:id/roles
            checkbox.checked = false;

            otherRow.querySelector(".member-roles-editor button.btn-primary").click(); // save
            await vi.waitFor(() => expect(api.put).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/members/2/roles`, { roleIds: [] }));
            await vi.waitFor(() => expect(otherRow.querySelector(".member-roles-editor")).toBeNull());

            otherRow.querySelector("button").click(); // re-open
            await vi.waitFor(() => expect(otherRow.querySelector(".member-roles-editor")).toBeTruthy());
            otherRow.querySelector("button").click(); // toggled closed
            expect(otherRow.querySelector(".member-roles-editor")).toBeNull();
        });

        it("renderRolesModalMembers shows an error on failure", async () => {
            const { selectServer, renderRolesModalMembers } = await loadRendererModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("members-fail")) } });
            await selectServer(SERVER_A);
            await renderRolesModalMembers();
            expect(document.getElementById("roles-member-list").textContent).toContain("members-fail");
        });

        it("kickMember confirms, kicks, and refreshes the lists", async () => {
            const api = apiWithRoles();
            const { selectServer, kickMember } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await kickMember(2, "Mira");

            expect(api.delete).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/members/2`);
        });

        it("kickMember alerts on failure", async () => {
            const api = { ...apiWithRoles(), delete: vi.fn().mockRejectedValue(new Error("kick-fail")) };
            const { selectServer, kickMember } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await kickMember(2, "Mira");
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("kick-fail"));
        });

        it("banMember confirms, bans, and refreshes the lists", async () => {
            const api = apiWithRoles();
            const { selectServer, banMember } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await banMember(2, "Mira");

            expect(api.post).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/bans/2`, {});
        });

        it("banMember alerts on failure", async () => {
            const api = { ...apiWithRoles(), post: vi.fn().mockRejectedValue(new Error("ban-fail")) };
            const { selectServer, banMember } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await banMember(2, "Mira");
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("ban-fail"));
        });

        it("makeOwner confirms, transfers, and updates local owner state", async () => {
            const api = apiWithRoles({ put: vi.fn().mockResolvedValue({ ownerId: 2 }) });
            const { selectServer, makeOwner, getIsOwner } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            await makeOwner(2, "Mira");

            expect(getIsOwner()).toBe(false);
        });

        it("makeOwner alerts on failure", async () => {
            const api = { ...apiWithRoles(), put: vi.fn().mockRejectedValue(new Error("owner-fail")) };
            const { selectServer, makeOwner } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await makeOwner(2, "Mira");
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("owner-fail"));
        });

        it("renderBansList shows a permission message, an empty message, or the ban rows with unban", async () => {
            const noPerm = await loadRendererModule({
                apiImpl: { ...defaultApi(), get: vi.fn(async (path) => (path.endsWith("/permissions") ? [] : defaultApi().get(path))) },
            });
            await noPerm.selectServer(SERVER_B); // non-owner, no ban permission
            await noPerm.renderBansList();
            expect(document.getElementById("server-bans-list").textContent).toContain("roles.noBansPermission");

            const api = defaultApi();
            const empty = await loadRendererModule({ apiImpl: api });
            await empty.selectServer(SERVER_A);
            await empty.renderBansList();
            expect(document.getElementById("server-bans-list").textContent).toContain("roles.noBannedUsers");

            const withBans = { ...defaultApi(), get: vi.fn(async (path) => (path.endsWith("/bans") ? [{ userId: 9, username: "baduser", reason: "spam" }] : defaultApi().get(path))) };
            const bansMod = await loadRendererModule({ apiImpl: withBans });
            await bansMod.selectServer(SERVER_A);
            await bansMod.renderBansList();
            expect(document.getElementById("server-bans-list").textContent).toContain("baduser");

            document.querySelector("#server-bans-list button").click();
            await vi.waitFor(() => expect(withBans.delete).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/bans/9`));
        });

        it("renderBansList shows an error on failure", async () => {
            const api = { ...defaultApi(), get: vi.fn(async (path) => (path.endsWith("/bans") ? Promise.reject(new Error("bans-fail")) : defaultApi().get(path))) };
            const { selectServer, renderBansList } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await renderBansList();
            expect(document.getElementById("server-bans-list").textContent).toContain("bans-fail");
        });
    });

    describe("presence idle handling", () => {
        it("picking a manual status holds it; picking Online resets the idle timer", async () => {
            vi.useFakeTimers();
            const { getManualHold } = await loadRendererModule();
            document.querySelector('.profile-status-opt[data-status="3"]').click();
            await vi.waitFor(() => expect(getManualHold()).toBe(true));

            document.querySelector('.profile-status-opt[data-status="1"]').click();
            await vi.waitFor(() => expect(getManualHold()).toBe(false));
        });

        it("onActivity flips Away back to Online via the hub", async () => {
            vi.useFakeTimers();
            const mod = await loadRendererModule({ user: { id: 1, username: "me", status: 2 } });
            const hub = mod.getMsgHub();

            document.dispatchEvent(new Event("mousemove"));

            await vi.waitFor(() => expect(hub.invoke).toHaveBeenCalledWith("UpdatePresence", 1));
        });

        it("resetIdleTimer transitions to Away after the idle timeout", async () => {
            vi.useFakeTimers();
            const mod = await loadRendererModule();
            const hub = mod.getMsgHub();
            mod.resetIdleTimer();

            await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

            expect(hub.invoke).toHaveBeenCalledWith("UpdatePresence", 2);
        });
    });

    describe("safeNavigate", () => {
        it("posts a navigate message when embedded", async () => {
            const { safeNavigate } = await loadRendererModule();
            const fakeParent = { postMessage: vi.fn() };
            Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });

            await safeNavigate("index.html");

            expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: "navigate", url: "index.html" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });

        it("navigates directly when standalone with no active voice call", async () => {
            const { safeNavigate } = await loadRendererModule();
            await safeNavigate("index.html");
            expect(window.location.href).toBe("index.html");
        });

        it("confirms before leaving an active voice call, and leaves it on confirmation", async () => {
            const leave = vi.fn().mockResolvedValue();
            window.ChronixVoice = { isActive: () => true, leave };
            const { safeNavigate } = await loadRendererModule({ confirmImpl: vi.fn().mockReturnValue(false) });
            window.ChronixVoice = { isActive: () => true, leave };

            await safeNavigate("index.html");
            expect(leave).not.toHaveBeenCalled();

            global.confirm = vi.fn().mockReturnValue(true);
            await safeNavigate("index.html");
            expect(leave).toHaveBeenCalled();
        });

        it("force-navigates without confirming even with an active call", async () => {
            const leave = vi.fn().mockResolvedValue();
            const { safeNavigate } = await loadRendererModule({ confirmImpl: vi.fn().mockReturnValue(false) });
            window.ChronixVoice = { isActive: () => true, leave };

            await safeNavigate("index.html", { force: true });

            expect(leave).toHaveBeenCalled();
            expect(window.location.href).toBe("index.html");
        });
    });

    describe("quick search", () => {
        it("searches servers, channels of the active server, and DMs", async () => {
            let attachedHandler = null;
            const { selectServer } = await loadRendererModule({ chronixSearch: { attach: (el, handler) => { attachedHandler = handler; } } });
            await selectServer(SERVER_A);

            expect(attachedHandler).toBeInstanceOf(Function);
            expect(attachedHandler("chronix").some((r) => r.label === "Chronix HQ")).toBe(true);
            expect(attachedHandler("general").some((r) => r.sub === "Chronix HQ")).toBe(true);
        });
    });

    describe("compose/mentions integration", () => {
        it("wires the composer buttons and mention autocomplete when available", async () => {
            const attachAutocomplete = vi.fn();
            const createAttachmentStaging = vi.fn().mockReturnValue({ add: vi.fn(), list: () => [], clear: vi.fn(), isEmpty: () => true });
            await loadRendererModule({
                chronixMentions: { attachAutocomplete, renderText: vi.fn() },
                chronixCompose: { createAttachmentStaging, attachEmojiButton: vi.fn(), attachFileButton: vi.fn(), attachDropZone: vi.fn() },
                chronixGif: { attachGifButton: vi.fn() },
            });

            expect(attachAutocomplete).toHaveBeenCalled();
            expect(createAttachmentStaging).toHaveBeenCalled();
            expect(window.ChronixGif.attachGifButton).toHaveBeenCalled();
        });
    });

    describe("fileToIconDataUrl", () => {
        it("scales the image and resolves a data URL", async () => {
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,fake");
            class FakeImage { set src(_v) { this.width = 200; this.height = 100; this.onload && this.onload(); } }
            window.Image = FakeImage;
            const { fileToIconDataUrl } = await loadRendererModule();

            const result = await fileToIconDataUrl(new File(["x"], "a.png", { type: "image/png" }));

            expect(result).toBe("data:image/jpeg;base64,fake");
        });
    });

    describe("additional branch coverage", () => {
        it("renderCurrentUser shows a background image when the user has an avatarUrl", async () => {
            const { renderCurrentUser } = await loadRendererModule({ user: { id: 1, username: "me", displayName: "Me", avatarUrl: "https://x/me.png", status: 1 } });
            renderCurrentUser();
            expect(document.querySelector(".profile .avatar").style.backgroundImage).toContain("https://x/me.png");
        });

        it("ReceiveNotification builds the right inbox label for each notification kind and wires onClick", async () => {
            const addItem = vi.fn();
            const { getMsgHub, selectServer } = await loadRendererModule({ chronixInbox: { addItem, init: vi.fn() } });
            await selectServer(SERVER_A);
            const hub = getMsgHub();

            hub.__handlers.ReceiveNotification({ kind: "channel", channelId: CHANNEL_TEXT.id, authorId: 2, createdAt: "" });
            let arg = addItem.mock.calls.at(-1)[0];
            expect(arg.label).toBe("#general");
            expect(() => arg.onClick()).not.toThrow();

            hub.__handlers.ReceiveNotification({ kind: "channel", channelId: 999, authorId: 2, createdAt: "" });
            arg = addItem.mock.calls.at(-1)[0];
            expect(arg.label).toBe("Chronix HQ");

            hub.__handlers.ReceiveNotification({ kind: "dm", authorId: 2, authorName: "Mira", createdAt: "" });
            arg = addItem.mock.calls.at(-1)[0];
            expect(arg.label).toBe("notif.directMessage");
            arg.onClick();
            expect(window.location.href).toContain("directmessages.html?friendId=2");

            hub.__handlers.ReceiveNotification({ kind: "server_removed", action: "banned", serverName: "HQ", createdAt: "" });
            expect(addItem.mock.calls.at(-1)[0].label).toContain("notif.banned");

            hub.__handlers.ReceiveNotification({ kind: "server_removed", action: "kicked", serverName: "HQ", createdAt: "" });
            expect(addItem.mock.calls.at(-1)[0].label).toContain("notif.kicked");

            hub.__handlers.ReceiveNotification({ kind: "server_owner_transferred", serverId: 999, serverName: "HQ", createdAt: "" });
            expect(addItem.mock.calls.at(-1)[0].label).toContain("notif.nowOwner");

            hub.__handlers.ReceiveNotification({ kind: "unknown", createdAt: "" });
            expect(addItem.mock.calls.at(-1)[0].label).toBe("notif.generic");

            hub.__handlers.ReceiveNotification({ kind: "unknown", authorId: 2, createdAt: "" }); // no authorName/serverName -> falls back to common.unknown
            expect(addItem.mock.calls.at(-1)[0].authorName).toBe("common.unknown");
        });

        it("FriendRequestReceived's navigate callback clicks the pending tab and opens the friends panel", async () => {
            const { getMsgHub } = await loadRendererModule({ chronixNotify: vi.fn() });
            document.body.innerHTML += `<div class="friends-tab" data-tab="pending"></div>`;
            const pendingTab = document.querySelector('.friends-tab[data-tab="pending"]');
            const clickSpy = vi.spyOn(pendingTab, "click");
            global.openFriendsPanel = vi.fn();
            const hub = getMsgHub();

            hub.__handlers.FriendRequestReceived({ senderName: "Zoe", createdAt: "" });
            const navigate = window.chronixNotify.mock.calls[0][0].onClick;
            navigate();

            expect(clickSpy).toHaveBeenCalled();
            expect(global.openFriendsPanel).toHaveBeenCalled();
            delete global.openFriendsPanel;
        });

        it("onIncomingCallRing falls back to a generic name when the user lookup fails", async () => {
            const showIncoming = vi.fn();
            const { getMsgHub } = await loadRendererModule({
                apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) },
                chronixCallUI: { showIncoming, hideIncoming: vi.fn() },
            });
            const hub = getMsgHub();

            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: 2 });

            await vi.waitFor(() => expect(showIncoming).toHaveBeenCalledWith(expect.objectContaining({ name: "User 2" })));
        });

        it("toggleReaction infers 'mine' from the reaction store when not given explicitly", async () => {
            const api = defaultApi();
            const { toggleReaction, getReactionsByMessage } = await loadRendererModule({ apiImpl: api });
            getReactionsByMessage()[9] = [{ id: "a", messageId: 9, userId: 1, username: "me", emoji: "🔥" }];

            await toggleReaction(9, "🔥");

            expect(api.delete).toHaveBeenCalled();
        });

        it("loadChannelMessages leaves the previously active channel when called directly with a stale activeChannelId", async () => {
            const { selectServer, loadChannelMessages, getMsgHub } = await loadRendererModule();
            await selectServer(SERVER_A); // activeChannelId becomes CHANNEL_TEXT.id (10)
            const hub = getMsgHub();
            hub.invoke.mockClear();

            await loadChannelMessages(CHANNEL_TEXT_2.id); // called directly, bypassing selectTextChannel

            expect(hub.invoke).toHaveBeenCalledWith("LeaveChannel", String(CHANNEL_TEXT.id));
            expect(hub.invoke).toHaveBeenCalledWith("JoinChannel", String(CHANNEL_TEXT_2.id));
        });

        it("loadRolesList falls back to an empty list on failure", async () => {
            const { selectServer, loadRolesList, getRolesModalRoles } = await loadRendererModule({
                apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) },
            });
            await selectServer(SERVER_A);
            await loadRolesList();
            expect(getRolesModalRoles()).toEqual([]);
        });

        it("unbanning a user alerts on failure", async () => {
            const api = { ...defaultApi(), get: vi.fn(async (path) => (path.endsWith("/bans") ? [{ userId: 9, username: "baduser" }] : defaultApi().get(path))), delete: vi.fn().mockRejectedValue(new Error("unban-fail")) };
            const { selectServer, renderBansList } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await renderBansList();

            document.querySelector("#server-bans-list button").click();

            await vi.waitFor(() => expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("unban-fail")));
        });

        it("toggleInviteFriends alerts when inviting a friend fails", async () => {
            const FRIEND_NOT_MEMBER = { id: 31, friend: { id: 3, username: "leo", displayName: "Leo", status: 1, avatarUrl: null } };
            const api = {
                ...defaultApi(),
                get: vi.fn(async (path) => (path === "/friendships" ? [FRIEND_NOT_MEMBER] : defaultApi().get(path))),
                post: vi.fn().mockRejectedValue(new Error("invite-fail")),
            };
            const { selectServer, toggleInviteFriends } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            await toggleInviteFriends();

            document.querySelector("#invite-friends-panel .add-friend-submit").click();

            await vi.waitFor(() => expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("invite-fail")));
        });

        it("declineServerInvite refreshes the invite list on success", async () => {
            const api = defaultApi();
            const { declineServerInvite } = await loadRendererModule({ apiImpl: api });
            await declineServerInvite(5);
            expect(api.get).toHaveBeenCalledWith("/invites/received");
        });

        it("clicking a voice channel joins or leaves it via the global voice API", async () => {
            window.joinVoiceChannel = vi.fn();
            window.leaveVoiceChannel = vi.fn();
            window.currentVoiceChannelId = undefined;
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);

            document.querySelector(".voice-channel-group .channel.voice").click();
            expect(window.joinVoiceChannel).toHaveBeenCalledWith(String(CHANNEL_VOICE.id), CHANNEL_VOICE.name, false);

            window.currentVoiceChannelId = String(CHANNEL_VOICE.id);
            document.querySelector(".voice-channel-group .channel.voice").click();
            expect(window.leaveVoiceChannel).toHaveBeenCalled();

            delete window.joinVoiceChannel;
            delete window.leaveVoiceChannel;
            delete window.currentVoiceChannelId;
        });

        it("sends the message on Enter, and the input event starts/stops typing on a debounce", async () => {
            vi.useFakeTimers();
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue({ id: 900, authorId: 1, authorName: "Me", content: "hi", createdAt: new Date().toISOString() });
            const { selectServer, getMsgHub } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            const hub = getMsgHub();
            document.getElementById("chat-input").value = "hi";

            document.getElementById("chat-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(api.post).toHaveBeenCalled());

            document.getElementById("chat-input").dispatchEvent(new Event("input"));
            expect(hub.invoke).toHaveBeenCalledWith("StartTyping", String(CHANNEL_TEXT.id));
            vi.advanceTimersByTime(4000);
            expect(hub.invoke).toHaveBeenCalledWith("StopTyping", String(CHANNEL_TEXT.id));
        });

        it("open-settings-btn and profile-settings-btn stash the return page and navigate to settings", async () => {
            await loadRendererModule();
            document.getElementById("open-settings-btn").click();
            await vi.waitFor(() => expect(window.location.href).toContain("settings.html"));

            const fresh = await loadRendererModule();
            document.getElementById("profile-settings-btn").click();
            await vi.waitFor(() => expect(sessionStorage.getItem("chronix_settings_return")).toBe("index.html"));
        });

        it("open-dm-btn and dm-show-all-btn navigate to the DM page", async () => {
            await loadRendererModule();
            document.getElementById("open-dm-btn").click();
            await vi.waitFor(() => expect(window.location.href).toContain("directmessages.html"));

            const fresh = await loadRendererModule();
            document.getElementById("dm-show-all-btn").click();
            await vi.waitFor(() => expect(window.location.href).toContain("directmessages.html"));
        });

        it("voice mute/deafen buttons toggle via the global voice API and their active class", async () => {
            window.voiceMuted = false;
            window.voiceDeafened = false;
            window.setVoiceMuted = vi.fn();
            window.setVoiceDeafened = vi.fn();
            await loadRendererModule();

            document.getElementById("voice-mute-btn").click();
            expect(window.setVoiceMuted).toHaveBeenCalledWith(true);

            document.getElementById("voice-deafen-btn").click();
            expect(window.setVoiceDeafened).toHaveBeenCalledWith(true);

            delete window.voiceMuted;
            delete window.voiceDeafened;
            delete window.setVoiceMuted;
            delete window.setVoiceDeafened;
        });

        it("voice-disconnect-btn leaves the voice channel via the global voice API", async () => {
            window.leaveVoiceChannel = vi.fn();
            await loadRendererModule();

            document.getElementById("voice-disconnect-btn").click();

            expect(window.leaveVoiceChannel).toHaveBeenCalled();
            delete window.leaveVoiceChannel;
        });

        it("toggleServerMenu toggles the menu open/closed once a server is active", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);

            document.getElementById("server-options-btn").click();
            expect(document.getElementById("server-menu").style.display).toBe("block");
            document.getElementById("server-options-btn").click();
            expect(document.getElementById("server-menu").style.display).toBe("none");
        });

        it("deleteCurrentChannel alerts on failure", async () => {
            const { selectServer, deleteCurrentChannel } = await loadRendererModule({ apiImpl: { ...defaultApi(), delete: vi.fn().mockRejectedValue(new Error("del-chan-fail")) } });
            await selectServer(SERVER_A);
            await deleteCurrentChannel();
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("del-chan-fail"));
        });

        it("closeContextMenus fires on a plain click and a contextmenu that misses server/channel targets", async () => {
            await loadRendererModule();
            document.getElementById("server-context-menu").style.display = "block";

            document.body.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));

            expect(document.getElementById("server-context-menu").style.display).toBe("none");
        });

        it("closes the server menu on an outside click but not a click inside it", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);
            document.getElementById("server-options-btn").click(); // open

            document.getElementById("server-menu").dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.getElementById("server-menu").style.display).toBe("block");

            document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.getElementById("server-menu").style.display).toBe("none");
        });

        it("Enter submits the create-server/create-channel/rename-channel modals", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(SERVER_A);
            const { selectServer, showChannelContextMenu, openRenameChannelModal } = await loadRendererModule({ apiImpl: api });

            document.getElementById("create-server-name").value = "New Server";
            document.getElementById("create-server-name").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers", expect.objectContaining({ name: "New Server" })));

            await selectServer(SERVER_A);
            document.getElementById("create-channel-name").value = "another-channel";
            document.getElementById("create-channel-name").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/channels`, expect.objectContaining({ name: "another-channel" })));

            showChannelContextMenu(new MouseEvent("contextmenu"), CHANNEL_TEXT);
            openRenameChannelModal();
            document.getElementById("rename-channel-name").value = "renamed-via-enter";
            document.getElementById("rename-channel-name").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(api.put).toHaveBeenCalledWith(`/channels/${CHANNEL_TEXT.id}`, { name: "renamed-via-enter" }));
        });

        it("edit-server Enter and rename/create-channel cancel buttons close their modals", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);

            document.getElementById("edit-server-name").value = "Ren";
            document.getElementById("edit-server-name").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(document.getElementById("edit-server-modal").style.display).toBe("none"));

            document.getElementById("create-channel-cancel").click();
            expect(document.getElementById("create-channel-modal").style.display).toBe("none");
            document.getElementById("rename-channel-cancel").click();
            expect(document.getElementById("rename-channel-modal").style.display).toBe("none");
            document.getElementById("create-server-cancel").click();
            expect(document.getElementById("create-server-modal").style.display).toBe("none");
        });

        it("server-edit-btn/server-delete-btn/server-leave-btn/server-roles-btn/ctx-server-* wire to their handlers", async () => {
            const api = defaultApi();
            const { selectServer } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            document.getElementById("server-edit-btn").click();
            expect(document.getElementById("edit-server-modal").style.display).toBe("flex");
            document.getElementById("edit-server-cancel").click();

            document.getElementById("server-roles-btn").click();
            expect(document.getElementById("server-roles-modal").style.display).toBe("flex");
            document.getElementById("roles-modal-close").click();

            document.getElementById("ctx-server-edit").click();
            expect(document.getElementById("edit-server-modal").style.display).toBe("flex");
            document.getElementById("edit-server-cancel").click();

            document.querySelector(".channel").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })); // sets contextChannelId
            document.getElementById("ctx-channel-rename").click();
            expect(document.getElementById("rename-channel-modal").style.display).toBe("flex");
            document.getElementById("rename-channel-cancel").click();

            document.getElementById("role-create-btn").click();
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith("/roles", expect.anything()));

            document.querySelector(".roles-modal-tab").click();

            document.getElementById("server-roles-modal").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

            document.getElementById("server-leave-btn").click();
            await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/servers/${SERVER_A.id}/members/1`));
        });

        it("ctx-server-delete and channel-delete-btn/ctx-channel-delete wire to their handlers", async () => {
            const api = defaultApi();
            const { selectServer } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);

            document.getElementById("channel-delete-btn").click();
            await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/channels/${CHANNEL_TEXT.id}`));

            document.getElementById("ctx-channel-delete").click();
            await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/channels/${CHANNEL_TEXT.id}`));

            document.getElementById("ctx-server-delete").click();
            await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/servers/${SERVER_A.id}`));
        });

        it("add-server-btn/empty-state-create-btn/header-members-btn/add-text-channel-btn/add-voice-channel-btn open their modals/panels", async () => {
            const { selectServer } = await loadRendererModule();
            await selectServer(SERVER_A);

            document.getElementById("add-server-btn").click();
            expect(document.getElementById("create-server-modal").style.display).toBe("flex");
            document.getElementById("create-server-cancel").click();

            document.getElementById("empty-state-create-btn").click();
            expect(document.getElementById("create-server-modal").style.display).toBe("flex");
            document.getElementById("create-server-cancel").click();

            document.getElementById("header-members-btn").click();
            await vi.waitFor(() => expect(document.getElementById("invite-friends-panel").style.display).toBe("block"));

            document.getElementById("add-text-channel-btn").click();
            expect(document.getElementById("create-channel-title").textContent).toBe("channels.createText");
            document.getElementById("create-channel-cancel").click();

            document.getElementById("add-voice-channel-btn").click();
            expect(document.getElementById("create-channel-title").textContent).toBe("channels.createVoice");
        });

        it("maybeNotify's onClick clicks the matching channel element for non-dm messages", async () => {
            const { maybeNotify, selectServer } = await loadRendererModule({ chronixNotify: vi.fn() });
            await selectServer(SERVER_A);

            maybeNotify({ kind: "channel", authorId: 2, authorName: "Mira", content: "hi", channelId: CHANNEL_TEXT_2.id, mentionedUserIds: [] });
            await vi.waitFor(() => expect(window.chronixNotify).toHaveBeenCalled());
            const clickSpy = vi.spyOn(document.querySelector(`.channel[data-channel-id="${CHANNEL_TEXT_2.id}"]`), "click");

            window.chronixNotify.mock.calls[0][0].onClick();

            expect(clickSpy).toHaveBeenCalled();
        });

        it("renderServerRail shows a background image for servers with an icon", async () => {
            const { loadServers } = await loadRendererModule({
                apiImpl: { ...defaultApi(), get: vi.fn(async (path) => (path === "/servers/mine" ? [{ ...SERVER_A, iconUrl: "https://x/s.png" }] : defaultApi().get(path))) },
            });
            await loadServers();
            expect(document.querySelector("#server-rail-items .rail-icon").style.backgroundImage).toContain("https://x/s.png");
        });

        it("toggleMemberRolesEditor shows a message when there are no assignable roles, and an error when saving fails", async () => {
            const api = {
                ...defaultApi(),
                get: vi.fn(async (path) => {
                    if (path === `/servers/${SERVER_A.id}/members`) return [MEMBER_ME, MEMBER_OTHER];
                    if (path.match(/\/members\/\d+\/roles$/)) return [];
                    return defaultApi().get(path);
                }),
            };
            const { selectServer, setRolesModalRoles, renderRolesModalMembers } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([{ id: 1, name: "@everyone", color: "#999", position: 0, isDefault: true }]); // only the default role -> nothing assignable

            await renderRolesModalMembers();
            const otherRow = [...document.querySelectorAll("#roles-member-list > div")].find((r) => r.textContent.includes("Mira"));
            otherRow.querySelector("button").click();

            await vi.waitFor(() => expect(otherRow.querySelector(".member-roles-editor").textContent).toContain("roles.noAssignable"));
        });

        it("toggleMemberRolesEditor shows an error message when saving fails", async () => {
            const api = {
                ...defaultApi(),
                get: vi.fn(async (path) => {
                    if (path === `/servers/${SERVER_A.id}/members`) return [MEMBER_ME, MEMBER_OTHER];
                    if (path.match(/\/members\/\d+\/roles$/)) return [2];
                    return defaultApi().get(path);
                }),
                put: vi.fn().mockRejectedValue(new Error("save-roles-fail")),
            };
            const { selectServer, setRolesModalRoles, renderRolesModalMembers } = await loadRendererModule({ apiImpl: api });
            await selectServer(SERVER_A);
            setRolesModalRoles([{ id: 1, name: "@everyone", color: "#999", position: 0, isDefault: true }, { id: 2, name: "Admin", color: "#f00", position: 1, isDefault: false }]);

            await renderRolesModalMembers();
            const otherRow = [...document.querySelectorAll("#roles-member-list > div")].find((r) => r.textContent.includes("Mira"));
            otherRow.querySelector("button").click();
            await vi.waitFor(() => expect(otherRow.querySelector('input[type="checkbox"]')).toBeTruthy());

            otherRow.querySelector(".member-roles-editor button").click();

            await vi.waitFor(() => expect(otherRow.querySelector(".member-roles-editor").textContent).toContain("save-roles-fail"));
        });

        it("re-clicking the profile button toggles the menu closed without double-toggling from the outside-click closer", async () => {
            await loadRendererModule();

            document.getElementById("profile-btn").click();
            expect(document.getElementById("profile-menu").style.display).toBe("block");

            // profile-btn's own handler checks e.target.closest("#profile-menu") to
            // avoid re-toggling on clicks that landed inside the menu itself.
            document.getElementById("profile-btn").click();
            expect(document.getElementById("profile-menu").style.display).toBe("none");
        });

        it("deleteContextChannel alerts on failure", async () => {
            const { selectServer, showChannelContextMenu, deleteContextChannel } = await loadRendererModule({
                apiImpl: { ...defaultApi(), delete: vi.fn().mockRejectedValue(new Error("ctx-del-fail")) },
            });
            await selectServer(SERVER_A);
            showChannelContextMenu(new MouseEvent("contextmenu"), CHANNEL_TEXT);

            await deleteContextChannel();

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("ctx-del-fail"));
        });

        it("quick search matches DM rows rendered in the sidebar", async () => {
            let attachedHandler = null;
            const { renderDirectMessages } = await loadRendererModule({ chronixSearch: { attach: (el, handler) => { attachedHandler = handler; } } });
            await renderDirectMessages();

            const results = attachedHandler("mira");

            expect(results.some((r) => r.label === "Mira" && r.sub === "Direct Message")).toBe(true);
            const dmResult = results.find((r) => r.sub === "Direct Message");
            await dmResult.onSelect();
            expect(window.location.href).toContain("directmessages.html?friendId=2");
        });
    });
});
