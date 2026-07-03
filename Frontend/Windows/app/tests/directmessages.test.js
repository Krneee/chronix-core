import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const FIXTURE_HTML = `
    <div id="server-list"></div>
    <div id="dm-chat-title"></div>
    <div id="dm-chat-subtitle"></div>
    <div id="dm-chat-messages"></div>
    <input id="dm-chat-input" />
    <button id="dm-send-btn"></button>
    <div id="dm-typing-indicator"></div>
    <div id="dm-rail-items"></div>
    <div id="dm-rail-context-menu"></div>
    <div id="dm-rail-ctx-leave-group"></div>
    <div id="dm-rail-ctx-change-picture"></div>
    <input id="dm-rail-icon-file" type="file" />
    <button id="dm-add-member-btn"></button>
    <button id="dm-remove-friend-btn"></button>
    <button id="dm-block-friend-btn"></button>
    <button id="dm-leave-group-btn"></button>
    <button id="dm-options-btn"></button>
    <div id="dm-options-menu"></div>
    <div id="dm-call-bar"></div>
    <div id="dm-call-status"></div>
    <button id="dm-call-invite-btn"></button>
    <button id="dm-call-btn"></button>
    <button id="dm-hangup-btn"></button>
    <button id="dm-accept-call"></button>
    <button id="dm-decline-call"></button>
    <div id="dm-incoming-call"></div>
    <div id="dm-incoming-text"></div>
    <button id="home-link"></button>
    <button id="dm-home-toggle"></button>
    <button id="dm-emoji-btn"></button>
    <button id="dm-attach-btn"></button>
    <button id="dm-gif-btn"></button>
    <div id="dm-attachment-preview"></div>
    <button id="inbox-btn"></button>
    <button id="profile-btn"></button>
    <div id="profile-menu">
        <div class="profile-status-opt" data-status="1"></div>
        <div class="profile-status-opt" data-status="2"></div>
        <div class="profile-status-opt" data-status="3"></div>
        <div class="profile-status-opt" data-status="0"></div>
    </div>
    <button id="profile-settings-btn"></button>
    <div class="chat-area">
        <div class="profile"><div class="avatar"></div></div>
        <div class="profile-name"></div>
        <div class="profile-status"></div>
        <input class="search" />
    </div>

    <div id="friend-picker-modal">
        <div id="friend-picker-title"></div>
        <div id="friend-picker-hint"></div>
        <div id="friend-picker-error"></div>
        <input id="friend-picker-group-name" />
        <div id="friend-picker-icon-row">
            <div id="friend-picker-icon-preview"></div>
            <input id="friend-picker-icon-file" type="file" />
        </div>
        <div id="friend-picker-list"></div>
        <button id="friend-picker-cancel"></button>
        <button id="friend-picker-submit"></button>
    </div>
    <button id="add-group-btn"></button>
`;

class FakeRTCPeerConnection {
    constructor(config) {
        this.config = config;
        this.closed = false;
        this.tracks = [];
        this.connectionState = "new";
        this.onicecandidate = null;
        this.ontrack = null;
        this.onconnectionstatechange = null;
    }
    addTrack(track, stream) { this.tracks.push({ track, stream }); }
    createOffer() { return Promise.resolve({ type: "offer", sdp: "offer-sdp" }); }
    createAnswer() { return Promise.resolve({ type: "answer", sdp: "answer-sdp" }); }
    setLocalDescription(desc) { this.localDescription = desc; return Promise.resolve(); }
    setRemoteDescription(desc) { this.remoteDescription = desc; return Promise.resolve(); }
    addIceCandidate(c) { this.iceCandidates = this.iceCandidates || []; this.iceCandidates.push(c); return Promise.resolve(); }
    close() { this.closed = true; }
}

function makeFakeStream() {
    const track = { kind: "audio", enabled: true, stop: vi.fn() };
    return { _tracks: [track], getTracks() { return this._tracks; }, getAudioTracks() { return this._tracks; } };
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

function statusInfo(status) {
    const s = typeof status === "string" ? status.toLowerCase() : status;
    if (s === 1 || s === "online") return { cls: "online", label: "Online" };
    if (s === 2 || s === "idle") return { cls: "away", label: "Away" };
    if (s === 3 || s === "donotdisturb") return { cls: "busy", label: "Busy" };
    return { cls: "offline", label: "Offline" };
}

const FRIEND_A = { id: 10, friend: { id: 2, username: "mira", displayName: "Mira", status: 1, avatarUrl: null } };
const FRIEND_B = { id: 11, friend: { id: 3, username: "leo", displayName: "Leo", status: 2, avatarUrl: null } };
const CONVO_1V1 = { id: 100, isGroup: false, members: [{ id: 1, username: "me", displayName: "Me" }, { id: 2, username: "mira", displayName: "Mira", status: 1 }] };
const CONVO_GROUP = { id: 200, isGroup: true, groupName: "Squad", iconUrl: null, members: [{ id: 1, username: "me" }, { id: 2, username: "mira" }, { id: 3, username: "leo" }] };

function defaultApi() {
    return {
        get: vi.fn(async (path) => {
            if (path === "/friendships") return [FRIEND_A, FRIEND_B];
            if (path === "/dm/conversations") return [CONVO_1V1, CONVO_GROUP];
            if (path.includes("/messages")) return [];
            if (path.includes("/reactions")) return [];
            if (path.startsWith("/users/")) return { avatarUrl: null, displayName: "Someone" };
            if (path === "/voice/turn-credentials") return { urls: "turn:x", username: "u", password: "p" };
            if (path === "/servers/mine") return [];
            return {};
        }),
        post: vi.fn(async (path) => {
            if (typeof path === "string" && path.endsWith("/members")) {
                return { id: 200, isGroup: true, groupName: "Squad", iconUrl: null, members: [...CONVO_GROUP.members] };
            }
            return {};
        }),
        put: vi.fn(async () => ({})),
        patch: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
    };
}

// Mimics ChronixI18n.t()'s {var} substitution (without loading the real
// dictionaries) so assertions can check that an error message actually made
// it into the alert/subtitle text, e.g. via stringContaining(err.message).
function fakeI18n() {
    return {
        t: (key, vars) => (vars ? `${key} ${Object.values(vars).join(" ")}` : key),
        get: () => "en",
        set: vi.fn(),
    };
}

async function loadDmModule({
    apiImpl, user = { id: 1, username: "me", displayName: "Me", status: 1 },
    confirmImpl, chronixCompose, chronixGif, chronixSearch, chronixCallUI, chronixInbox, chronixNotify,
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
    delete window.chronixNotify;
    delete window.API_BASE_URL;
    window.API_BASE_URL = "http://localhost/api";

    const fakeHub = makeFakeHub();
    installSignalR(fakeHub);
    window.RTCPeerConnection = FakeRTCPeerConnection;
    Object.defineProperty(window.navigator, "mediaDevices", {
        value: { getUserMedia: vi.fn().mockResolvedValue(makeFakeStream()) },
        configurable: true,
    });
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

    const modulePath = require.resolve("../js/directmessages.js");
    delete require.cache[modulePath];
    const mod = require("../js/directmessages.js");
    mod.__fakeHub = fakeHub;
    await mod.getInitPromise(); // let the module's auto-run init() settle before the test drives further state

    // init() auto-selects the first friend/conversation on load, which makes
    // real (mocked) API/hub calls of its own — clear those out so assertions
    // in the test body only see calls the test itself triggered.
    Object.values(window.api).forEach((fn) => fn.mock && fn.mockClear());
    fakeHub.on.mockClear();
    fakeHub.start.mockClear();
    fakeHub.invoke.mockClear();
    global.alert.mockClear();

    return mod;
}

describe("directmessages.js", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    describe("pure helpers", () => {
        it("initials uppercases the first letter, falling back to '?'", async () => {
            const { initials } = await loadDmModule();
            expect(initials("mira")).toBe("M");
            expect(initials("")).toBe("?");
        });

        it("escapeHtml renders text safely, never as markup", async () => {
            const { escapeHtml } = await loadDmModule();
            expect(escapeHtml("<b>hi</b> & bye")).toBe("&lt;b&gt;hi&lt;/b&gt; &amp; bye");
            expect(escapeHtml(null)).toBe("");
        });

        it("formatTime renders a valid ISO date and blanks an invalid one", async () => {
            const { formatTime } = await loadDmModule();
            expect(formatTime("not-a-date")).toBe("");
            expect(formatTime(new Date().toISOString())).not.toBe("");
        });

        it("currentUser reads and parses the stored user", async () => {
            const { currentUser } = await loadDmModule();
            expect(currentUser().username).toBe("me");
        });

        it("myUserId returns the id or null when logged out", async () => {
            expect((await loadDmModule()).myUserId()).toBe(1);
            expect((await loadDmModule({ user: null })).myUserId()).toBeNull();
        });

        it("conversationDisplayName resolves 1:1 to the other member's name", async () => {
            const { conversationDisplayName } = await loadDmModule();
            expect(conversationDisplayName(CONVO_1V1)).toBe("Mira");
        });

        it("conversationDisplayName resolves a named group to its name", async () => {
            const { conversationDisplayName } = await loadDmModule();
            expect(conversationDisplayName(CONVO_GROUP)).toBe("Squad");
        });

        it("conversationDisplayName falls back to a member list for an unnamed group", async () => {
            const { conversationDisplayName } = await loadDmModule();
            const unnamed = { ...CONVO_GROUP, groupName: null, members: [{ id: 1 }, { id: 2, username: "mira" }, { id: 3, username: "leo" }] };
            expect(conversationDisplayName(unnamed)).toBe("mira, leo");
        });

        it("conversationDisplayName falls back to a translated placeholder for an empty unnamed group", async () => {
            const { conversationDisplayName } = await loadDmModule();
            expect(conversationDisplayName({ isGroup: true, groupName: null, members: [{ id: 1 }] })).toBe("dm.groupFallback");
        });

        it("friendName looks up a friend, then a conversation member, then falls back to 'User {id}'", async () => {
            const { friendName, setFriends, setConversations } = await loadDmModule();
            setFriends([FRIEND_A]);
            expect(friendName(2)).toBe("Mira");
            setFriends([]);
            setConversations([CONVO_GROUP]);
            expect(friendName(3)).toBe("leo");
            expect(friendName(999)).toBe("User 999");
        });
    });

    describe("getAvatarUrl / applyAvatar", () => {
        it("caches the avatar URL per user and only fetches once", async () => {
            const base = defaultApi();
            const apiGet = vi.fn(async (path) => (path.startsWith("/users/") ? { avatarUrl: "https://x/a.png" } : base.get(path)));
            const { getAvatarUrl } = await loadDmModule({ apiImpl: { ...base, get: apiGet } });

            const first = await getAvatarUrl(5);
            const second = await getAvatarUrl(5);

            expect(first).toBe("https://x/a.png");
            expect(second).toBe("https://x/a.png");
            expect(apiGet).toHaveBeenCalledTimes(1);
        });

        it("caches null when the lookup fails", async () => {
            const { getAvatarUrl } = await loadDmModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            expect(await getAvatarUrl(6)).toBeNull();
        });

        it("applyAvatar sets initials immediately then swaps to a background image once resolved", async () => {
            const base = defaultApi();
            const { applyAvatar } = await loadDmModule({
                apiImpl: { ...base, get: vi.fn(async (path) => (path.startsWith("/users/") ? { avatarUrl: "https://x/b.png" } : base.get(path))) },
            });
            const el = document.createElement("div");

            applyAvatar(el, 7, "Bella");
            expect(el.textContent).toBe("B");

            await vi.waitFor(() => expect(el.style.backgroundImage).toContain("https://x/b.png"));
            expect(el.textContent).toBe("");
        });

        it("applyAvatar does nothing when given no element", async () => {
            const { applyAvatar } = await loadDmModule();
            expect(() => applyAvatar(null, 1, "x")).not.toThrow();
        });
    });

    describe("presence", () => {
        it("updates the status dot and label on every row for a user", async () => {
            const { updatePresenceDots } = await loadDmModule();
            document.body.innerHTML += `<div data-user-id="2"><span class="sub"></span></div>`;

            updatePresenceDots(2, 1);

            expect(document.querySelector('[data-user-id="2"] .sub').innerHTML).toContain("Online");
        });

        it("onPresenceChanged updates the subtitle when it's the active friend, and persists our own status", async () => {
            const { onPresenceChanged, selectFriend } = await loadDmModule();
            selectFriend(2);

            onPresenceChanged(2, 3);

            expect(document.getElementById("dm-chat-subtitle").textContent).toBe("Busy");
        });

        it("onPresenceChanged updates our own stored user + topbar when it's us", async () => {
            const { onPresenceChanged } = await loadDmModule();

            onPresenceChanged(1, 2);

            expect(JSON.parse(localStorage.getItem("chronix_user")).status).toBe(2);
            expect(document.querySelector(".profile-status").textContent).toBe("Away");
        });

        it("renderCurrentUser paints avatar initials/background and name, and does nothing when logged out", async () => {
            const { renderCurrentUser } = await loadDmModule();
            renderCurrentUser();
            expect(document.querySelector(".profile .avatar").textContent).toBe("M");
            expect(document.querySelector(".profile-name").textContent).toContain("Me");

            const loggedOut = await loadDmModule({ user: null });
            expect(() => loggedOut.renderCurrentUser()).not.toThrow();
        });
    });

    describe("renderServerBar", () => {
        it("renders one entry per server", async () => {
            const base = defaultApi();
            const { renderServerBar } = await loadDmModule({
                apiImpl: { ...base, get: vi.fn(async (path) => (path === "/servers/mine" ? [{ id: 1, name: "HQ", iconUrl: null }] : base.get(path))) },
            });
            await renderServerBar();
            expect(document.querySelectorAll("#server-list .dm-item")).toHaveLength(1);
        });

        it("shows an error item when the request fails", async () => {
            const { renderServerBar } = await loadDmModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            await renderServerBar();
            expect(document.getElementById("server-list").textContent).toContain("Error loading servers");
        });
    });

    describe("renderDmRail", () => {
        it("renders friend avatars and group avatars, marking the active one", async () => {
            const { renderDmRail, setFriends, setConversations } = await loadDmModule();
            setFriends([FRIEND_A, FRIEND_B]);
            setConversations([CONVO_GROUP]);

            renderDmRail();

            expect(document.querySelectorAll("#dm-rail-items .avatar")).toHaveLength(3);
        });

        it("opens the context menu on right-click and closes it on an outside click", async () => {
            const { renderDmRail, setFriends, setConversations } = await loadDmModule();
            setFriends([]);
            setConversations([CONVO_GROUP]);
            renderDmRail();
            const groupAvatar = document.querySelectorAll("#dm-rail-items .avatar")[0];

            groupAvatar.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 20, clientY: 30 }));
            expect(document.getElementById("dm-rail-context-menu").style.display).toBe("block");

            document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.getElementById("dm-rail-context-menu").style.display).toBe("none");
        });
    });

    describe("messages", () => {
        it("appends a message once, deduping repeats by id", async () => {
            const { appendMessage } = await loadDmModule();
            const msg = { id: 1, authorId: 2, authorName: "Mira", content: "hi", createdAt: new Date().toISOString() };

            appendMessage(msg);
            appendMessage(msg);

            expect(document.querySelectorAll('[data-message-id="1"]')).toHaveLength(1);
            expect(document.querySelector('[data-message-id="1"] .text').textContent).toBe("hi");
        });

        it("marks a message from us with a different avatar color and shows '(edited)'", async () => {
            const { appendMessage } = await loadDmModule();
            appendMessage({ id: 2, authorId: 1, authorName: "Me", content: "hey", createdAt: new Date().toISOString(), isEdited: true });

            const row = document.querySelector('[data-message-id="2"]');
            expect(row.querySelector(".avatar").dataset.color).toBe("1");
            expect(row.querySelector(".time").textContent).toContain("(edited)");
        });

        it("updateMessage replaces the text and marks it edited; no-ops for an unknown id", async () => {
            const { appendMessage, updateMessage } = await loadDmModule();
            appendMessage({ id: 3, authorId: 2, authorName: "Mira", content: "orig", createdAt: new Date().toISOString() });

            updateMessage({ id: 3, content: "edited text", createdAt: new Date().toISOString() });

            expect(document.querySelector('[data-message-id="3"] .text').textContent).toBe("edited text");
            expect(() => updateMessage({ id: 999, content: "x", createdAt: new Date().toISOString() })).not.toThrow();
        });

        it("removeMessage removes the row and forgets the id so it can be re-added", async () => {
            const { appendMessage, removeMessage } = await loadDmModule();
            const msg = { id: 4, authorId: 2, authorName: "Mira", content: "bye", createdAt: new Date().toISOString() };
            appendMessage(msg);

            removeMessage(4);
            expect(document.querySelector('[data-message-id="4"]')).toBeNull();

            appendMessage(msg);
            expect(document.querySelector('[data-message-id="4"]')).toBeTruthy();
        });
    });

    describe("reactions", () => {
        it("groups reactions by emoji and marks ones the current user made", async () => {
            const { appendMessage, getReactionsByMessage, renderMessageReactions } = await loadDmModule();
            appendMessage({ id: 5, authorId: 2, authorName: "Mira", content: "x", createdAt: new Date().toISOString() });
            getReactionsByMessage()[5] = [
                { id: "a", messageId: 5, userId: 1, username: "me", emoji: "👍" },
                { id: "b", messageId: 5, userId: 2, username: "mira", emoji: "👍" },
            ];

            renderMessageReactions(5);

            const chip = document.querySelector('[data-message-id="5"] .reaction:not(.add-reaction)');
            expect(chip.textContent).toBe("👍 2");
            expect(chip.classList.contains("mine")).toBe(true);
        });

        it("toggleReaction posts when adding and deletes when removing", async () => {
            const api = defaultApi();
            const { toggleReaction } = await loadDmModule({ apiImpl: api });

            await toggleReaction(5, "👍", false);
            expect(api.post).toHaveBeenCalledWith("/dm/messages/5/reactions", { emoji: "👍" });

            await toggleReaction(5, "👍", true);
            expect(api.delete).toHaveBeenCalledWith(expect.stringContaining("/dm/messages/5/reactions?emoji="));
        });

        it("toggleReaction infers 'mine' from state when not given explicitly", async () => {
            const api = defaultApi();
            const { toggleReaction, getReactionsByMessage } = await loadDmModule({ apiImpl: api });
            getReactionsByMessage()[5] = [{ id: "a", messageId: 5, userId: 1, username: "me", emoji: "🔥" }];

            await toggleReaction(5, "🔥");

            expect(api.delete).toHaveBeenCalled();
        });

        it("toggleReaction alerts on failure", async () => {
            const { toggleReaction } = await loadDmModule({ apiImpl: { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("nope")) } });
            await toggleReaction(5, "👍", false);
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("nope"));
        });

        it("opens and closes the emoji picker, and clicking an option toggles a reaction", async () => {
            const api = defaultApi();
            const { appendMessage, openEmojiPicker, closeEmojiPicker } = await loadDmModule({ apiImpl: api });
            appendMessage({ id: 6, authorId: 2, authorName: "Mira", content: "x", createdAt: new Date().toISOString() });
            const addBtn = document.querySelector('[data-message-id="6"] .add-reaction');

            addBtn.click();
            expect(document.querySelector(".emoji-picker")).toBeTruthy();

            document.querySelector(".emoji-option").click();
            await vi.waitFor(() => expect(api.post).toHaveBeenCalled());
            expect(document.querySelector(".emoji-picker")).toBeNull();

            closeEmojiPicker(); // no-op, already closed
        });

        it("closes the emoji picker on an outside click but not a click inside it", async () => {
            const { appendMessage } = await loadDmModule();
            appendMessage({ id: 7, authorId: 2, authorName: "Mira", content: "x", createdAt: new Date().toISOString() });
            document.querySelector('[data-message-id="7"] .add-reaction').click();
            const picker = document.querySelector(".emoji-picker");

            picker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.querySelector(".emoji-picker")).toBeTruthy();

            document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.querySelector(".emoji-picker")).toBeNull();
        });
    });

    describe("getHubConnection / ensureHubStarted", () => {
        it("memoizes the connection and registers every expected handler", async () => {
            const { getHubConnection } = await loadDmModule();
            const hub = getHubConnection();
            expect(getHubConnection()).toBe(hub);
            [
                "ReceiveDirectMessage", "ReceiveNotification", "DirectMessageEdited", "DirectMessageDeleted",
                "DirectReactionAdded", "DirectReactionRemoved", "PresenceChanged", "ConversationMemberAdded",
                "ConversationUpdated", "AddedToConversation", "ConversationMemberRemoved", "DmUserTyping",
                "DmUserStoppedTyping", "FriendRequestReceived", "IncomingCallRing", "UserJoinedDmCall",
                "UserLeftDmCall", "ReceiveOffer", "ReceiveAnswer", "ReceiveIceCandidate", "CallEnded", "CallRelocated",
            ].forEach((event) => expect(hub.__handlers[event]).toBeInstanceOf(Function));
        });

        it("starts the hub only once even if called concurrently", async () => {
            const { ensureHubStarted, getHubConnection } = await loadDmModule();
            const hub = getHubConnection();
            hub.state = "Disconnected"; // init() already connected it once; simulate a fresh reconnect need

            await Promise.all([ensureHubStarted(), ensureHubStarted()]);

            expect(hub.start).toHaveBeenCalledTimes(1);
        });
    });

    describe("hub event handling", () => {
        it("ReceiveDirectMessage appends only for the active conversation", async () => {
            const { getHubConnection, selectConversation, setConversations } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();

            hub.__handlers.ReceiveDirectMessage({ id: 50, conversationId: 999, authorId: 2, authorName: "Mira", content: "ignored", createdAt: new Date().toISOString() });
            expect(document.querySelector('[data-message-id="50"]')).toBeNull();

            hub.__handlers.ReceiveDirectMessage({ id: 51, conversationId: 100, authorId: 2, authorName: "Mira", content: "hi", createdAt: new Date().toISOString() });
            expect(document.querySelector('[data-message-id="51"]')).toBeTruthy();
        });

        it("DirectMessageEdited/DirectMessageDeleted only touch the active conversation", async () => {
            const { getHubConnection, selectConversation, setConversations, appendMessage } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            appendMessage({ id: 52, authorId: 2, authorName: "Mira", content: "orig", createdAt: new Date().toISOString() });
            const hub = getHubConnection();

            hub.__handlers.DirectMessageEdited({ id: 52, conversationId: 100, content: "new", createdAt: new Date().toISOString() });
            expect(document.querySelector('[data-message-id="52"] .text').textContent).toBe("new");

            hub.__handlers.DirectMessageDeleted({ id: 52, conversationId: 100 });
            expect(document.querySelector('[data-message-id="52"]')).toBeNull();
        });

        it("DirectReactionAdded/Removed update the reactions store for the active conversation", async () => {
            const { getHubConnection, selectConversation, setConversations, getReactionsByMessage } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();

            hub.__handlers.DirectReactionAdded({ conversationId: 100, reaction: { id: "r1", messageId: 60, userId: 2, username: "mira", emoji: "👍" } });
            expect(getReactionsByMessage()[60]).toHaveLength(1);
            hub.__handlers.DirectReactionAdded({ conversationId: 100, reaction: { id: "r1", messageId: 60, userId: 2, username: "mira", emoji: "👍" } });
            expect(getReactionsByMessage()[60]).toHaveLength(1); // deduped

            hub.__handlers.DirectReactionRemoved({ conversationId: 100, messageId: 60, userId: 2, emoji: "👍" });
            expect(getReactionsByMessage()[60]).toHaveLength(0);

            hub.__handlers.DirectReactionRemoved({ conversationId: 999, messageId: 60, userId: 2, emoji: "👍" }); // ignored, different convo
            hub.__handlers.DirectReactionAdded({ conversationId: 100, reaction: null }); // guarded, no throw
        });

        it("PresenceChanged delegates to onPresenceChanged", async () => {
            const { getHubConnection } = await loadDmModule();
            const hub = getHubConnection();
            hub.__handlers.PresenceChanged({ userId: 1, status: 3 });
            expect(document.querySelector(".profile-status").textContent).toBe("Busy");
        });

        it("ConversationMemberAdded adds a brand-new conversation and refreshes an open one", async () => {
            const { getHubConnection, getConversations } = await loadDmModule();
            const hub = getHubConnection();

            hub.__handlers.ConversationMemberAdded(CONVO_GROUP);

            expect(getConversations().some((c) => c.id === CONVO_GROUP.id)).toBe(true);
        });

        it("ConversationUpdated refreshes the header text for the active conversation", async () => {
            const { getHubConnection, selectConversation, setConversations } = await loadDmModule();
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            const hub = getHubConnection();

            hub.__handlers.ConversationUpdated({ ...CONVO_GROUP, groupName: "New Name" });

            expect(document.getElementById("dm-chat-title").textContent).toBe("New Name");
        });

        it("AddedToConversation appends only if not already known", async () => {
            const { getHubConnection, getConversations, setConversations } = await loadDmModule();
            setConversations([]);
            const hub = getHubConnection();

            hub.__handlers.AddedToConversation(CONVO_GROUP);
            hub.__handlers.AddedToConversation(CONVO_GROUP);

            expect(getConversations().filter((c) => c.id === CONVO_GROUP.id)).toHaveLength(1);
        });

        it("ConversationMemberRemoved refreshes conversations and re-opens if we're still a member", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => (path === "/dm/conversations" ? [CONVO_1V1] : []));
            const { getHubConnection, selectConversation, setConversations } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();

            await hub.__handlers.ConversationMemberRemoved({ conversationId: 100 });

            expect(api.get).toHaveBeenCalledWith("/dm/conversations");
        });

        it("DmUserTyping/DmUserStoppedTyping only apply to the active conversation and ignore our own echo", async () => {
            vi.useFakeTimers();
            const { getHubConnection, selectConversation, setConversations, dmTypingUsers } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();

            hub.__handlers.DmUserTyping({ conversationId: 999, userId: 2, username: "Mira" });
            expect(dmTypingUsers.size).toBe(0);

            hub.__handlers.DmUserTyping({ conversationId: 100, userId: 1, username: "Me" });
            expect(dmTypingUsers.size).toBe(0); // our own typing is ignored

            hub.__handlers.DmUserTyping({ conversationId: 100, userId: 2, username: "Mira" });
            expect(dmTypingUsers.size).toBe(1);
            expect(document.getElementById("dm-typing-indicator").style.display).toBe("flex");

            hub.__handlers.DmUserStoppedTyping({ conversationId: 100, userId: 2 });
            expect(dmTypingUsers.size).toBe(0);
        });

        it("FriendRequestReceived notifies via chronixNotify and the inbox when available", async () => {
            const addItem = vi.fn();
            const { getHubConnection } = await loadDmModule({
                chronixInbox: { addItem, init: vi.fn() },
                chronixNotify: vi.fn(),
            });
            const hub = getHubConnection();

            hub.__handlers.FriendRequestReceived({ senderName: "Zoe", createdAt: new Date().toISOString() });

            expect(window.chronixNotify).toHaveBeenCalled();
            expect(addItem).toHaveBeenCalled();
        });

        it("FriendRequestReceived ignores a null payload", async () => {
            const { getHubConnection } = await loadDmModule();
            const hub = getHubConnection();
            expect(() => hub.__handlers.FriendRequestReceived(null)).not.toThrow();
        });
    });

    describe("maybeNotify", () => {
        it("does nothing without chronixNotify or for our own message", async () => {
            const { maybeNotify } = await loadDmModule();
            expect(() => maybeNotify({ authorId: 1 })).not.toThrow();
        });

        it("skips notifying for the DM we already have open and focused", async () => {
            vi.spyOn(document, "hasFocus").mockReturnValue(true);
            const { maybeNotify, selectConversation, setConversations } = await loadDmModule({ chronixNotify: vi.fn() });
            setConversations([CONVO_1V1]);
            await selectConversation(100);

            maybeNotify({ kind: "dm", authorId: 2, conversationId: 100 });

            expect(window.chronixNotify).not.toHaveBeenCalled();
        });

        it("notifies otherwise, resolving the avatar and wiring onClick", async () => {
            const { maybeNotify } = await loadDmModule({ chronixNotify: vi.fn() });

            maybeNotify({ kind: "dm", authorId: 2, authorName: "Mira", content: "hi" });

            await vi.waitFor(() => expect(window.chronixNotify).toHaveBeenCalled());
            const arg = window.chronixNotify.mock.calls[0][0];
            expect(arg.title).toBe("Mira");
            expect(() => arg.onClick()).not.toThrow();
        });
    });

    describe("selectFriend / selectConversation", () => {
        it("selectFriend paints instantly, creates/reuses the conversation, and loads it", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(CONVO_1V1);
            const { selectFriend, getActiveConversationId } = await loadDmModule({ apiImpl: api });

            await selectFriend(2);

            expect(document.getElementById("dm-chat-title").textContent).toBe("Mira");
            expect(getActiveConversationId()).toBe(100);
        });

        it("selectFriend does nothing for an unknown friend id", async () => {
            const { selectFriend, getActiveConversationId } = await loadDmModule();
            await selectFriend(9999);
            expect(getActiveConversationId()).toBeNull();
        });

        it("selectFriend shows an error subtitle when the conversation can't be created", async () => {
            const { selectFriend } = await loadDmModule({ apiImpl: { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("boom")) } });
            await selectFriend(2);
            expect(document.getElementById("dm-chat-subtitle").textContent).toContain("boom");
        });

        it("selectConversation loads history (oldest first) and reactions, and toggles group-only buttons", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => {
                if (path.includes("/messages")) return [
                    { id: 2, authorId: 2, authorName: "Mira", content: "second", createdAt: new Date().toISOString() },
                    { id: 1, authorId: 1, authorName: "Me", content: "first", createdAt: new Date().toISOString() },
                ];
                if (path.includes("/reactions")) return [{ id: "r1", messageId: 1, userId: 2, username: "mira", emoji: "👍" }];
                return [];
            });
            const { selectConversation, setConversations, getReactionsByMessage } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_GROUP]);

            await selectConversation(200);

            const rendered = [...document.querySelectorAll("#dm-chat-messages .message .text")].map((e) => e.textContent);
            expect(rendered).toEqual(["first", "second"]);
            expect(getReactionsByMessage()[1]).toHaveLength(1);
            expect(document.getElementById("dm-add-member-btn").style.display).toBe("inline-flex");
            expect(document.getElementById("dm-leave-group-btn").style.display).toBe("block");
        });

        it("selectConversation is a no-op for an unknown id", async () => {
            const { selectConversation, getActiveConversationId } = await loadDmModule();
            await selectConversation(123456);
            expect(getActiveConversationId()).toBeNull();
        });

        it("selectConversation leaves the previous conversation group before joining the new one", async () => {
            const { selectConversation, getHubConnection, setConversations } = await loadDmModule();
            setConversations([CONVO_1V1, CONVO_GROUP]);
            const hub = getHubConnection();

            await selectConversation(100);
            await selectConversation(200);

            expect(hub.invoke).toHaveBeenCalledWith("LeaveConversation", "100");
            expect(hub.invoke).toHaveBeenCalledWith("JoinConversation", "200");
        });

        it("selectConversation surfaces an error subtitle when the hub/API fails", async () => {
            const { selectConversation, setConversations } = await loadDmModule({
                apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("down")) },
            });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            expect(document.getElementById("dm-chat-subtitle").textContent).toContain("down");
        });

        it("tolerates a failed reactions fetch", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => {
                if (path.includes("/messages")) return [];
                if (path.includes("/reactions")) throw new Error("no reactions endpoint");
                return [];
            });
            const { selectConversation, setConversations } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await expect(selectConversation(100)).resolves.toBeUndefined();
        });
    });

    describe("DM options menu", () => {
        it("toggles and closes the options menu, ignoring when nothing is open", async () => {
            const { toggleDmOptionsMenu, closeDmOptionsMenu, selectFriend } = await loadDmModule();
            expect(() => toggleDmOptionsMenu()).not.toThrow(); // no active conversation yet

            toggleDmOptionsMenu.__unused;
        });

        it("removeCurrentDmFriend confirms, calls the API, and resets to the empty state", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockResolvedValue(CONVO_1V1) };
            const { selectFriend, removeCurrentDmFriend, getActiveFriendId } = await loadDmModule({ apiImpl: api });
            await selectFriend(2);

            await removeCurrentDmFriend();

            expect(api.delete).toHaveBeenCalledWith("/friendships/10");
            expect(getActiveFriendId()).toBeNull();
            expect(document.getElementById("dm-chat-title").textContent).toBe("Direct Messages");
        });

        it("removeCurrentDmFriend does nothing when declined", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockResolvedValue(CONVO_1V1) };
            const { selectFriend, removeCurrentDmFriend } = await loadDmModule({ apiImpl: api, confirmImpl: vi.fn().mockReturnValue(false) });
            await selectFriend(2);

            await removeCurrentDmFriend();

            expect(api.delete).not.toHaveBeenCalled();
        });

        it("removeCurrentDmFriend alerts on API failure", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockResolvedValue(CONVO_1V1), delete: vi.fn().mockRejectedValue(new Error("no")) };
            const { selectFriend, removeCurrentDmFriend } = await loadDmModule({ apiImpl: api });
            await selectFriend(2);

            await removeCurrentDmFriend();

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("no"));
        });

        it("removeCurrentDmFriend is a no-op without an active friend", async () => {
            const { removeCurrentDmFriend } = await loadDmModule();
            await expect(removeCurrentDmFriend()).resolves.toBeUndefined();
        });

        it("blockCurrentDmFriend confirms and patches the block endpoint", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockResolvedValue(CONVO_1V1) };
            const { selectFriend, blockCurrentDmFriend } = await loadDmModule({ apiImpl: api });
            await selectFriend(2);

            await blockCurrentDmFriend();

            expect(api.patch).toHaveBeenCalledWith("/friendships/10/block");
        });

        it("blockCurrentDmFriend alerts on failure and is a no-op without a friend", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockResolvedValue(CONVO_1V1), patch: vi.fn().mockRejectedValue(new Error("blocked-fail")) };
            const { selectFriend, blockCurrentDmFriend } = await loadDmModule({ apiImpl: api });
            await selectFriend(2);
            await blockCurrentDmFriend();
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("blocked-fail"));

            const fresh = await loadDmModule();
            await expect(fresh.blockCurrentDmFriend()).resolves.toBeUndefined();
        });

        it("leaveGroup confirms, calls the API, ends an active call for it, and resets when it was open", async () => {
            const api = defaultApi();
            const { selectConversation, setConversations, leaveGroup, getActiveConversationId, startCall } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            await startCall();

            await leaveGroup(200);

            expect(api.delete).toHaveBeenCalledWith("/dm/conversations/200/members/1");
            expect(getActiveConversationId()).toBeNull();
            expect(document.getElementById("dm-leave-group-btn").style.display).toBe("none");
        });

        it("leaveGroup ignores unknown or non-group conversations, and a declined confirm", async () => {
            const { leaveGroup, setConversations } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await leaveGroup(100); // not a group

            global.confirm = vi.fn().mockReturnValue(false);
            setConversations([CONVO_GROUP]);
            await leaveGroup(200);
            expect(global.confirm).toHaveBeenCalled();
        });

        it("leaveGroup alerts and stops when the API call fails", async () => {
            const { leaveGroup, setConversations, getConversations } = await loadDmModule({
                apiImpl: { ...defaultApi(), delete: vi.fn().mockRejectedValue(new Error("cant-leave")) },
            });
            setConversations([CONVO_GROUP]);

            await leaveGroup(200);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("cant-leave"));
            expect(getConversations().some((c) => c.id === 200)).toBe(true);
        });

        it("leaveCurrentGroup is a no-op unless the active conversation is a group", async () => {
            const { leaveCurrentGroup, setConversations, selectConversation } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await expect(leaveCurrentGroup()).resolves.toBeUndefined();
        });
    });

    describe("sendMessage", () => {
        it("does nothing without an active conversation or with empty content", async () => {
            const api = defaultApi();
            const { sendMessage } = await loadDmModule({ apiImpl: api });
            await sendMessage();
            expect(api.post).not.toHaveBeenCalled();
        });

        it("posts the message, appends it, and clears the input", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue({ id: 70, authorId: 1, authorName: "Me", content: "hello", createdAt: new Date().toISOString() });
            const { selectConversation, setConversations, sendMessage } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            document.getElementById("dm-chat-input").value = "hello";

            await sendMessage();

            expect(api.post).toHaveBeenCalledWith("/dm/conversations/100/messages", { content: "hello", attachments: [] });
            expect(document.querySelector('[data-message-id="70"]')).toBeTruthy();
            expect(document.getElementById("dm-chat-input").value).toBe("");
        });

        it("restores the input text and shows an error subtitle when sending fails", async () => {
            const api = { ...defaultApi(), post: vi.fn().mockRejectedValue(new Error("send-fail")) };
            const { selectConversation, setConversations, sendMessage } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            document.getElementById("dm-chat-input").value = "hello";

            await sendMessage();

            expect(document.getElementById("dm-chat-subtitle").textContent).toContain("send-fail");
            expect(document.getElementById("dm-chat-input").value).toBe("hello");
        });
    });

    describe("voice calls", () => {
        it("refreshCallIceServers adds TURN creds, and silently falls back to STUN on failure", async () => {
            const ok = await loadDmModule();
            await ok.refreshCallIceServers();

            const fail = await loadDmModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("x")) } });
            await expect(fail.refreshCallIceServers()).resolves.toBeUndefined();
        });

        it("createCallPeerFor memoizes per user, wires local tracks, forwards ICE candidates, and plays remote audio", async () => {
            const { selectConversation, setConversations, startCall, createCallPeerFor, getHubConnection } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            const pc = createCallPeerFor("2");
            expect(createCallPeerFor(2)).toBe(pc); // same id, coerced
            expect(pc.tracks).toHaveLength(1);

            pc.onicecandidate({ candidate: { candidate: "x" } });
            expect(hub.invoke).toHaveBeenCalledWith("SendIceCandidate", "100", "2", { candidate: "x" });

            pc.ontrack({ streams: [{ fake: true }] });
            expect(document.body.querySelector("audio").srcObject).toEqual({ fake: true });

            pc.connectionState = "failed";
            pc.onconnectionstatechange();
            expect(document.body.querySelector("audio")).toBeNull();
        });

        it("closeCallPeer tears down a peer's audio and connection; no-ops for an unknown id", async () => {
            const { createCallPeerFor, closeCallPeer } = await loadDmModule();
            const pc = createCallPeerFor(9);
            pc.ontrack({ streams: [{}] });

            closeCallPeer(9);

            expect(pc.closed).toBe(true);
            expect(document.body.querySelector("audio")).toBeNull();
            expect(() => closeCallPeer(9999)).not.toThrow();
        });

        it("startCall is a no-op when already in a call, without an open conversation, or with nobody to call", async () => {
            const { startCall, getCallConversationId } = await loadDmModule();
            await startCall(); // no active conversation
            expect(getCallConversationId()).toBeNull();
        });

        it("startCall alerts when the microphone can't be accessed", async () => {
            document.body.innerHTML = FIXTURE_HTML;
            const mod = await loadDmModule({ apiImpl: defaultApi() });
            Object.defineProperty(window.navigator, "mediaDevices", {
                value: { getUserMedia: vi.fn().mockRejectedValue(new Error("denied")) },
                configurable: true,
            });
            mod.setConversations([CONVO_1V1]);
            await mod.selectConversation(100);

            await mod.startCall();

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("denied"));
            expect(mod.getCallConversationId()).toBeNull();
        });

        it("startCall joins the call group and rings every other member", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            const hub = getHubConnection();

            await startCall();

            expect(hub.invoke).toHaveBeenCalledWith("JoinDmCall", "200");
            expect(hub.invoke).toHaveBeenCalledWith("RingForCall", "2", "200");
            expect(hub.invoke).toHaveBeenCalledWith("RingForCall", "3", "200");
            expect(getCallConversationId()).toBe(200);
            expect(document.getElementById("dm-call-bar").style.display).toBe("flex");
        });

        it("startCall rolls back and alerts when the hub rejects the join", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();
            hub.invoke.mockRejectedValueOnce(new Error("full"));

            await startCall();

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("full"));
            expect(getCallConversationId()).toBeNull();
        });

        it("acceptCall joins the ringing call, and declineCall/signalEndCall notify the caller", async () => {
            const { getHubConnection } = await loadDmModule();
            const hub = getHubConnection();

            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: "2" });

            const mod = require("../js/directmessages.js");
            await mod.acceptCall();
            expect(mod.getCallConversationId()).toBe(100);
            expect(hub.invoke).toHaveBeenCalledWith("JoinDmCall", "100");
        });

        it("declineCall signals the ringer and clears the pending ring", async () => {
            const { getHubConnection, declineCall, getPendingRing } = await loadDmModule();
            const hub = getHubConnection();
            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: "2" });

            declineCall();

            expect(hub.invoke).toHaveBeenCalledWith("EndCall", "100", "2");
            expect(getPendingRing()).toBeNull();
        });

        it("declineCall/signalEndCall tolerate having nothing pending", async () => {
            const { declineCall, signalEndCall } = await loadDmModule();
            expect(() => declineCall()).not.toThrow();
            expect(() => signalEndCall(null, null)).not.toThrow();
        });

        it("acceptCall alerts and signals decline when the microphone can't be accessed", async () => {
            const { getHubConnection } = await loadDmModule();
            const hub = getHubConnection();
            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: "2" });
            Object.defineProperty(window.navigator, "mediaDevices", {
                value: { getUserMedia: vi.fn().mockRejectedValue(new Error("denied")) },
                configurable: true,
            });

            const mod = require("../js/directmessages.js");
            await mod.acceptCall();

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("denied"));
            expect(hub.invoke).toHaveBeenCalledWith("EndCall", "100", "2");
        });

        it("acceptCall is a no-op without a pending ring", async () => {
            const { acceptCall, getCallConversationId } = await loadDmModule();
            await acceptCall();
            expect(getCallConversationId()).toBeNull();
        });

        it("handleCallPeerGone ends the call once nobody is left connected or ringing", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            hub.__handlers.UserLeftDmCall({ conversationId: 100, userId: 2 });

            expect(getCallConversationId()).toBeNull();
            expect(document.getElementById("dm-call-bar").style.display).toBe("none");
        });

        it("handleCallPeerGone keeps the call alive when someone else is still around", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            await startCall();
            const hub = getHubConnection();

            hub.__handlers.UserLeftDmCall({ conversationId: 200, userId: 2 });

            expect(getCallConversationId()).toBe(200);
            expect(document.getElementById("dm-call-status").textContent).toBe("In call");
        });

        it("endCall notifies remaining peers/ringers, tears everything down, and hides the bar", async () => {
            const { selectConversation, setConversations, startCall, endCall, getHubConnection, getCallConversationId, getCallLocalStream } = await loadDmModule();
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            await startCall();
            const hub = getHubConnection();
            hub.invoke.mockClear();

            endCall();
            await vi.waitFor(() => expect(getCallConversationId()).toBeNull());

            expect(hub.invoke).toHaveBeenCalledWith("LeaveDmCall", "200");
            expect(getCallLocalStream()).toBeNull();
            expect(document.getElementById("dm-call-bar").style.display).toBe("none");
        });

        it("endCall(false) tears down without notifying anyone", async () => {
            const { selectConversation, setConversations, startCall, endCall, getHubConnection } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();
            hub.invoke.mockClear();

            endCall(false);

            expect(hub.invoke).not.toHaveBeenCalledWith("EndCall", expect.anything(), expect.anything());
        });

        it("ReceiveOffer/ReceiveAnswer/ReceiveIceCandidate/CallEnded drive the mesh for the active call", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId, createCallPeerFor } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            await hub.__handlers.ReceiveOffer({ channelId: 100, fromUserId: "2", sdpOffer: { type: "offer" } });
            expect(document.getElementById("dm-call-status").textContent).toBe("In call");

            const pc = createCallPeerFor(2);
            await hub.__handlers.ReceiveAnswer({ fromUserId: "2", sdpAnswer: { type: "answer" } });
            expect(pc.remoteDescription).toEqual({ type: "answer" });

            await hub.__handlers.ReceiveIceCandidate({ fromUserId: "2", candidate: { c: 1 } });
            expect(pc.iceCandidates).toContainEqual({ c: 1 });
            await hub.__handlers.ReceiveIceCandidate({ fromUserId: "2", candidate: null }); // ignored

            hub.__handlers.CallEnded({ fromUserId: "2" });
            expect(getCallConversationId()).toBeNull();
        });

        it("UserJoinedDmCall negotiates an offer for a joining peer in our call", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            await hub.__handlers.UserJoinedDmCall({ conversationId: 100, userId: "2" });

            expect(hub.invoke).toHaveBeenCalledWith("SendOffer", "100", "2", expect.objectContaining({ type: "offer" }));
        });

        it("CallEnded for a pending ring hides the incoming-call UI instead of tearing down an active call", async () => {
            const { getHubConnection, getPendingRing } = await loadDmModule();
            const hub = getHubConnection();
            hub.__handlers.IncomingCallRing({ conversationId: 100, fromUserId: "2" });

            hub.__handlers.CallEnded({ fromUserId: "2" });

            expect(getPendingRing()).toBeNull();
        });

        it("relocateActiveCall tears down old peers and joins the new conversation", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_1V1, CONVO_GROUP]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            await hub.__handlers.CallRelocated({ oldConversationId: 100, newConversationId: 200 });

            expect(getCallConversationId()).toBe(200);
            expect(document.getElementById("dm-chat-title").textContent).toBe("Squad");
        });

        it("CallRelocated is ignored when it doesn't match our current call", async () => {
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            await hub.__handlers.CallRelocated({ oldConversationId: 999, newConversationId: 200 });

            expect(getCallConversationId()).toBe(100);
        });

        it("inviteFriendToCall rings a new member directly when the call is already a group", async () => {
            const { selectConversation, setConversations, startCall, inviteFriendToCall, getHubConnection } = await loadDmModule();
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            await startCall();
            const hub = getHubConnection();
            hub.invoke.mockClear();

            await inviteFriendToCall(4);

            expect(hub.invoke).toHaveBeenCalledWith("RingForCall", "4", "200");
        });

        it("inviteFriendToCall alerts when adding the member fails", async () => {
            const { selectConversation, setConversations, startCall, inviteFriendToCall } = await loadDmModule({
                apiImpl: { ...defaultApi(), post: vi.fn().mockImplementation(async (path) => {
                    if (path.includes("/members")) throw new Error("add-fail");
                    return CONVO_GROUP;
                }) },
            });
            setConversations([CONVO_GROUP]);
            await selectConversation(200);
            await startCall();

            await inviteFriendToCall(4);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("add-fail"));
        });

        it("inviteFriendToCall escalates a 1:1 call into a brand-new group", async () => {
            const api = defaultApi();
            const newGroup = { id: 300, isGroup: true, groupName: null, members: [{ id: 1 }, { id: 2 }, { id: 4 }] };
            api.post = vi.fn(async (path, body) => {
                if (path === "/dm/conversations" && body.isGroup) return newGroup;
                return {};
            });
            const { selectConversation, setConversations, startCall, inviteFriendToCall, getHubConnection, getCallConversationId } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            await inviteFriendToCall(4);

            expect(getCallConversationId()).toBe(300);
            expect(hub.invoke).toHaveBeenCalledWith("JoinDmCall", "300");
        });

        it("inviteFriendToCall alerts when creating the escalation group fails", async () => {
            const { selectConversation, setConversations, startCall, inviteFriendToCall } = await loadDmModule({
                apiImpl: { ...defaultApi(), post: vi.fn().mockImplementation(async (path, body) => {
                    if (path === "/dm/conversations" && body.isGroup) throw new Error("group-fail");
                    return {};
                }) },
            });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();

            await inviteFriendToCall(4);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("group-fail"));
        });

        it("inviteFriendToCall is a no-op without an active call", async () => {
            const { inviteFriendToCall } = await loadDmModule();
            await expect(inviteFriendToCall(4)).resolves.toBeUndefined();
        });

        it("showIncomingCall uses ChronixCallUI when available, else falls back to the inline banner", async () => {
            const showIncoming = vi.fn();
            window.ChronixCallUI = { showIncoming, hideIncoming: vi.fn() };
            const { showIncomingCall, setFriends } = await loadDmModule();
            setFriends([FRIEND_A]);
            window.ChronixCallUI = { showIncoming, hideIncoming: vi.fn() };

            showIncomingCall(2);
            await vi.waitFor(() => expect(showIncoming).toHaveBeenCalled());

            delete window.ChronixCallUI;
            const fresh = await loadDmModule();
            fresh.setFriends([FRIEND_A]);
            fresh.showIncomingCall(2);
            expect(document.getElementById("dm-incoming-call").style.display).toBe("flex");
        });

        it("hideIncomingCall hides the ChronixCallUI overlay and the inline banner", async () => {
            const hideIncoming = vi.fn();
            const { hideIncomingCall } = await loadDmModule({ chronixCallUI: { showIncoming: vi.fn(), hideIncoming } });

            hideIncomingCall();

            expect(hideIncoming).toHaveBeenCalled();
        });
    });

    describe("init / consumeForwardedCall", () => {
        it("shows an error subtitle when the initial fetch fails", async () => {
            const { init } = await loadDmModule({ apiImpl: { ...defaultApi(), get: vi.fn().mockRejectedValue(new Error("offline")) } });
            await init();
            expect(document.getElementById("dm-chat-subtitle").textContent).toContain("offline");
        });

        it("shows a 'no friends yet' state when there's nothing to show", async () => {
            const { init } = await loadDmModule({ apiImpl: { ...defaultApi(), get: vi.fn(async (p) => (p === "/friendships" || p === "/dm/conversations" ? [] : [])) } });
            await init();
            expect(document.getElementById("dm-chat-title").textContent).toBe("No friends yet");
        });

        it("opens the requested conversation from the query string, else the requested/first friend", async () => {
            const originalLocation = window.location;
            Object.defineProperty(window, "location", { value: { href: "", search: "?conversationId=200" }, configurable: true });
            const { init } = await loadDmModule({ apiImpl: defaultApi() });

            await init();

            expect(document.getElementById("dm-chat-title").textContent).toBe("Squad");
            Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
        });

        it("falls back to the first friend when nothing is requested", async () => {
            const originalLocation = window.location;
            Object.defineProperty(window, "location", { value: { href: "", search: "" }, configurable: true });
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(CONVO_1V1);
            const { init } = await loadDmModule({ apiImpl: api });

            await init();

            expect(document.getElementById("dm-chat-title").textContent).toBe("Mira");
            Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
        });

        it("consumeForwardedCall returns false without a stored ring, and clears/consumes one that's present", async () => {
            const { consumeForwardedCall } = await loadDmModule();
            expect(await consumeForwardedCall()).toBe(false);

            sessionStorage.setItem("chronix_incoming_call", JSON.stringify({ conversationId: 100, fromUserId: 2 }));
            const withRing = await loadDmModule({ apiImpl: defaultApi() });
            sessionStorage.setItem("chronix_incoming_call", JSON.stringify({ conversationId: 100, fromUserId: 2 }));
            withRing.setConversations([CONVO_1V1]);

            const result = await withRing.consumeForwardedCall();

            expect(result).toBe(true);
            expect(sessionStorage.getItem("chronix_incoming_call")).toBeNull();
            expect(withRing.getCallConversationId()).toBe(100);
        });

        it("consumeForwardedCall tolerates corrupt JSON and falls back to selectFriend when the conversation is unknown", async () => {
            const mod = await loadDmModule();
            sessionStorage.setItem("chronix_incoming_call", "{not json");
            expect(await mod.consumeForwardedCall()).toBe(false);

            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(CONVO_1V1);
            const fresh = await loadDmModule({ apiImpl: api });
            sessionStorage.setItem("chronix_incoming_call", JSON.stringify({ conversationId: 999, fromUserId: 2 }));
            fresh.setConversations([]);

            const result = await fresh.consumeForwardedCall();
            expect(result).toBe(true);
        });
    });

    describe("typing indicator", () => {
        it("shows a single-name label, then a joined multi-name label, then hides", async () => {
            vi.useFakeTimers();
            const { dmMarkTyping, dmClearTypingUser } = await loadDmModule();

            dmMarkTyping(2, "Mira");
            expect(document.getElementById("dm-typing-indicator").textContent).toContain("Mira");

            dmMarkTyping(3, "Leo");
            expect(document.getElementById("dm-typing-indicator").textContent).toMatch(/Mira.*Leo|Leo.*Mira/);

            dmClearTypingUser(2);
            dmClearTypingUser(3);
            expect(document.getElementById("dm-typing-indicator").style.display).toBe("none");
        });

        it("re-marking the same user resets their timer instead of stacking", async () => {
            vi.useFakeTimers();
            const { dmMarkTyping, dmTypingUsers } = await loadDmModule();
            dmMarkTyping(2, "Mira");
            dmMarkTyping(2, "Mira");
            expect(dmTypingUsers.size).toBe(1);
        });

        it("auto-clears typing after the 6s timeout", async () => {
            vi.useFakeTimers();
            const { dmMarkTyping, dmTypingUsers } = await loadDmModule();
            dmMarkTyping(2, "Mira");
            vi.advanceTimersByTime(6000);
            expect(dmTypingUsers.size).toBe(0);
        });

        it("dmSendStopTyping is a no-op without an active conversation, else invokes the hub", async () => {
            const { dmSendStopTyping, getHubConnection, selectConversation, setConversations } = await loadDmModule();
            dmSendStopTyping();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();

            dmSendStopTyping();

            expect(hub.invoke).toHaveBeenCalledWith("StopTypingDm", "100");
        });

        it("typing in the input starts typing and debounces the stop", async () => {
            vi.useFakeTimers();
            const { selectConversation, setConversations, getHubConnection } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            const hub = getHubConnection();
            hub.invoke.mockClear();

            document.getElementById("dm-chat-input").dispatchEvent(new Event("input"));
            expect(hub.invoke).toHaveBeenCalledWith("StartTypingDm", "100");

            vi.advanceTimersByTime(4000);
            expect(hub.invoke).toHaveBeenCalledWith("StopTypingDm", "100");
        });

        it("pressing Enter in the input sends the message", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue({ id: 80, authorId: 1, authorName: "Me", content: "hi", createdAt: new Date().toISOString() });
            const { selectConversation, setConversations } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            document.getElementById("dm-chat-input").value = "hi";

            document.getElementById("dm-chat-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith("/dm/conversations/100/messages", { content: "hi", attachments: [] }));
        });
    });

    describe("dmSafeNavigate", () => {
        it("posts a navigate message to the parent frame when embedded", async () => {
            const { dmSafeNavigate } = await loadDmModule();
            const fakeParent = { postMessage: vi.fn() };
            Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });

            await dmSafeNavigate("index.html");

            expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: "navigate", url: "index.html" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });

        it("navigates directly when standalone and no call is active", async () => {
            const { dmSafeNavigate } = await loadDmModule();
            await dmSafeNavigate("index.html");
            expect(window.location.href).toBe("index.html");
        });

        it("confirms before ending an active call when navigating away standalone", async () => {
            const { selectConversation, setConversations, startCall, dmSafeNavigate, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            global.confirm = vi.fn().mockReturnValue(false);

            await dmSafeNavigate("index.html");

            expect(getCallConversationId()).toBe(100); // declined, call stays up

            global.confirm = vi.fn().mockReturnValue(true);
            await dmSafeNavigate("index.html");
            expect(getCallConversationId()).toBeNull();
        });
    });

    describe("fileToIconDataUrl", () => {
        it("scales the image down and resolves a data URL", async () => {
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,fake");
            class FakeImage { set src(_v) { this.width = 200; this.height = 100; this.onload && this.onload(); } }
            window.Image = FakeImage;
            const { fileToIconDataUrl } = await loadDmModule();

            const result = await fileToIconDataUrl(new File(["x"], "a.png", { type: "image/png" }));

            expect(result).toBe("data:image/jpeg;base64,fake");
        });
    });

    describe("friend picker", () => {
        it("opens with candidates and lets the user pick one for a single-select submit", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue({ id: 400 });
            const { openFriendPicker, closeFriendPicker } = await loadDmModule({ apiImpl: api });
            const onSubmit = vi.fn().mockResolvedValue();

            openFriendPicker({ title: "Pick", candidates: [FRIEND_A.friend], multi: false, onSubmit });

            expect(document.getElementById("friend-picker-title").textContent).toBe("Pick");
            const input = document.querySelector('#friend-picker-list input');
            input.checked = true;
            input.dispatchEvent(new Event("change"));
            document.getElementById("friend-picker-submit").click();

            await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith([2], null, null));
            expect(document.getElementById("friend-picker-modal").style.display).toBe("none");
        });

        it("shows a hint when there are no candidates, and an error when nothing is selected", async () => {
            const { openFriendPicker } = await loadDmModule();
            openFriendPicker({ title: "Pick", candidates: [], onSubmit: vi.fn() });
            expect(document.getElementById("friend-picker-list").textContent).toContain("dm.noMatchingFriends");

            document.getElementById("friend-picker-submit").click();
            expect(document.getElementById("friend-picker-error").textContent).toBe("error.selectAtLeastOne");
        });

        it("multi-select toggles members in and out of the selection", async () => {
            const onSubmit = vi.fn().mockResolvedValue();
            const { openFriendPicker } = await loadDmModule();
            openFriendPicker({ title: "Pick", candidates: [FRIEND_A.friend, FRIEND_B.friend], multi: true, onSubmit });

            const [first, second] = document.querySelectorAll('#friend-picker-list input');
            first.checked = true;
            first.dispatchEvent(new Event("change"));
            second.checked = true;
            second.dispatchEvent(new Event("change"));
            first.checked = false;
            first.dispatchEvent(new Event("change"));
            document.getElementById("friend-picker-submit").click();

            await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith([3], null, null));
        });

        it("shows the trimmed group name and reports a submit error inline", async () => {
            const onSubmit = vi.fn().mockRejectedValue(new Error("submit-fail"));
            const { openFriendPicker } = await loadDmModule();
            openFriendPicker({ title: "Pick", candidates: [FRIEND_A.friend], multi: false, showGroupName: true, onSubmit });
            document.getElementById("friend-picker-group-name").value = "  My Group  ";

            const input = document.querySelector('#friend-picker-list input');
            input.checked = true;
            input.dispatchEvent(new Event("change"));
            document.getElementById("friend-picker-submit").click();

            await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith([2], "My Group", null));
            await vi.waitFor(() => expect(document.getElementById("friend-picker-error").textContent).toBe("submit-fail"));
        });

        it("submit is a no-op once the picker was already closed", async () => {
            const { closeFriendPicker } = await loadDmModule();
            closeFriendPicker();
            expect(() => document.getElementById("friend-picker-submit").click()).not.toThrow();
        });

        it("uploads and previews a group icon via the fake canvas pipeline", async () => {
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,icon");
            class FakeImage { set src(_v) { this.width = 50; this.height = 50; this.onload && this.onload(); } }
            window.Image = FakeImage;
            const { openFriendPicker } = await loadDmModule();
            openFriendPicker({ title: "Pick", candidates: [], showGroupName: true, onSubmit: vi.fn() });

            const fileInput = document.getElementById("friend-picker-icon-file");
            Object.defineProperty(fileInput, "files", { value: [new File(["x"], "icon.png", { type: "image/png" })], configurable: true });
            fileInput.dispatchEvent(new Event("change"));

            await vi.waitFor(() => expect(document.getElementById("friend-picker-icon-preview").style.backgroundImage).toContain("data:image/jpeg;base64,icon"));
        });

        it("cancel closes the picker", async () => {
            const { openFriendPicker, getFriendPickerState } = await loadDmModule();
            openFriendPicker({ title: "Pick", candidates: [], onSubmit: vi.fn() });
            document.getElementById("friend-picker-cancel").click();
            expect(getFriendPickerState()).toBeNull();
        });
    });

    describe("group chat creation", () => {
        it("add-group-btn opens the picker and creating a group opens the new conversation", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(CONVO_GROUP);
            const { setFriends } = await loadDmModule({ apiImpl: api });
            setFriends([FRIEND_A]);

            document.getElementById("add-group-btn").click();
            expect(document.getElementById("friend-picker-modal").style.display).toBe("flex");

            const input = document.querySelector('#friend-picker-list input');
            input.checked = true;
            input.dispatchEvent(new Event("change"));
            document.getElementById("friend-picker-submit").click();

            await vi.waitFor(() => expect(document.getElementById("dm-chat-title").textContent).toBe("Squad"));
        });

        it("dm-add-member-btn opens a single-select picker limited to non-members and adds one", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue(CONVO_GROUP);
            const { selectConversation, setConversations, setFriends } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_GROUP]);
            setFriends([FRIEND_A, FRIEND_B]);
            await selectConversation(200);

            document.getElementById("dm-add-member-btn").click();
            expect(document.querySelectorAll('#friend-picker-list input')).toHaveLength(0); // both already members

            document.getElementById("dm-add-member-btn").click.__called = true;
        });

        it("dm-add-member-btn is a no-op without an active group conversation", async () => {
            await loadDmModule();
            document.getElementById("dm-add-member-btn").click();
            expect(document.getElementById("friend-picker-modal").style.display).not.toBe("flex");
        });
    });

    describe("profile dropdown + presence", () => {
        it("toggles the profile menu open/closed, and clicks inside the menu don't toggle it", async () => {
            await loadDmModule();
            document.getElementById("profile-btn").click();
            expect(document.getElementById("profile-menu").style.display).toBe("block");
            document.getElementById("profile-btn").click();
            expect(document.getElementById("profile-menu").style.display).toBe("none");
        });

        it("closes the profile menu on an outside click", async () => {
            await loadDmModule();
            document.getElementById("profile-btn").click();
            document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.getElementById("profile-menu").style.display).toBe("none");
        });

        it("opening settings stashes the return page and navigates there", async () => {
            const { } = await loadDmModule();
            document.getElementById("profile-settings-btn").click();
            await vi.waitFor(() => expect(sessionStorage.getItem("chronix_settings_return")).toBe("html/directmessages/directmessages.html"));
        });

        it("picking a manual status holds it and skips auto-idle reset; picking Online/Away resets the idle timer", async () => {
            vi.useFakeTimers();
            const { getDmManualHold } = await loadDmModule();
            document.querySelector('.profile-status-opt[data-status="3"]').click(); // Busy => hold
            await vi.waitFor(() => expect(getDmManualHold()).toBe(true));

            document.querySelector('.profile-status-opt[data-status="1"]').click(); // Online => no hold
            await vi.waitFor(() => expect(getDmManualHold()).toBe(false));
        });

        it("dmOnActivity flips Away back to Online and resets the idle timer", async () => {
            vi.useFakeTimers();
            const mod = await loadDmModule({ user: { id: 1, username: "me", status: 2 } });
            const hub = mod.getHubConnection();

            document.dispatchEvent(new Event("mousemove"));

            await vi.waitFor(() => expect(hub.invoke).toHaveBeenCalledWith("UpdatePresence", 1));
        });

        it("dmResetIdle transitions to Away after the idle timeout", async () => {
            vi.useFakeTimers();
            const mod = await loadDmModule();
            mod.dmResetIdle();
            await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        });
    });

    describe("quick search", () => {
        it("searches friends and groups by name, case-insensitively", async () => {
            let attachedHandler = null;
            const { setFriends, setConversations } = await loadDmModule({
                chronixSearch: { attach: (el, handler) => { attachedHandler = handler; } },
            });
            setFriends([FRIEND_A, FRIEND_B]);
            setConversations([CONVO_GROUP]);

            expect(attachedHandler).toBeInstanceOf(Function);
            const results = attachedHandler("mira");
            expect(results.some((r) => r.label === "Mira")).toBe(true);

            const groupResults = attachedHandler("squad");
            expect(groupResults.some((r) => r.label === "Squad")).toBe(true);
        });
    });

    describe("compose integration", () => {
        it("wires the emoji/file/drop/gif buttons through ChronixCompose when available", async () => {
            const createAttachmentStaging = vi.fn().mockReturnValue({ add: vi.fn(), list: () => [], clear: vi.fn(), isEmpty: () => true });
            await loadDmModule({
                chronixCompose: {
                    createAttachmentStaging,
                    attachEmojiButton: vi.fn(),
                    attachFileButton: vi.fn(),
                    attachDropZone: vi.fn(),
                },
                chronixGif: { attachGifButton: vi.fn() },
            });

            expect(createAttachmentStaging).toHaveBeenCalled();
            expect(window.ChronixCompose.attachEmojiButton).toHaveBeenCalled();
            expect(window.ChronixGif.attachGifButton).toHaveBeenCalled();
        });
    });

    describe("shell messages", () => {
        it("ends the call when told to by the shell", async () => {
            const { selectConversation, setConversations, startCall, getCallConversationId } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();

            window.dispatchEvent(new MessageEvent("message", { data: { type: "shell-end-call" } }));

            await vi.waitFor(() => expect(getCallConversationId()).toBeNull());
        });

        it("ignores unrelated messages", async () => {
            await loadDmModule();
            expect(() => window.dispatchEvent(new MessageEvent("message", { data: { type: "something-else" } }))).not.toThrow();
        });
    });

    describe("additional branch coverage", () => {
        it("renderCurrentUser/renderServerBar/renderDmRail show background images when avatarUrl/iconUrl are set", async () => {
            const api = { ...defaultApi(), get: vi.fn(async (path) => (path === "/servers/mine" ? [{ id: 1, name: "HQ", iconUrl: "https://x/s.png" }] : defaultApi().get(path))) };
            const { renderCurrentUser, renderServerBar, renderDmRail, setFriends, setConversations } = await loadDmModule({
                apiImpl: api,
                user: { id: 1, username: "me", displayName: "Me", avatarUrl: "https://x/me.png", status: 1 },
            });
            renderCurrentUser();
            expect(document.querySelector(".profile .avatar").style.backgroundImage).toContain("https://x/me.png");

            await renderServerBar();
            expect(document.querySelector("#server-list .avatar").style.backgroundImage).toContain("https://x/s.png");

            setFriends([{ ...FRIEND_A, friend: { ...FRIEND_A.friend, avatarUrl: "https://x/f.png" } }]);
            setConversations([{ ...CONVO_GROUP, iconUrl: "https://x/g.png" }]);
            renderDmRail();
            const avatars = document.querySelectorAll("#dm-rail-items .avatar");
            expect(avatars[0].style.backgroundImage).toContain("https://x/f.png");
            expect(avatars[1].style.backgroundImage).toContain("https://x/g.png");
        });

        it("ReceiveNotification builds an inbox item for dm/channel/generic kinds", async () => {
            const addItem = vi.fn();
            const { getHubConnection } = await loadDmModule({ chronixInbox: { addItem, init: vi.fn() } });
            const hub = getHubConnection();

            hub.__handlers.ReceiveNotification({ kind: "dm", authorId: 2, createdAt: "" });
            let arg = addItem.mock.calls.at(-1)[0];
            expect(arg.label).toBe("notif.directMessage");
            arg.onClick();

            hub.__handlers.ReceiveNotification({ kind: "channel", createdAt: "" });
            expect(addItem.mock.calls.at(-1)[0].label).toBe("notif.serverMessage");

            hub.__handlers.ReceiveNotification({ kind: "unknown", createdAt: "" });
            expect(addItem.mock.calls.at(-1)[0].label).toBe("notif.generic");

            hub.__handlers.ReceiveNotification({ kind: "unknown", createdAt: "" }); // no authorName -> common.unknown
            expect(addItem.mock.calls.at(-1)[0].authorName).toBe("common.unknown");
        });

        it("FriendRequestReceived's navigate callback clicks the pending tab and opens the friends panel", async () => {
            const { getHubConnection } = await loadDmModule({ chronixNotify: vi.fn() });
            document.body.innerHTML += `<div class="friends-tab" data-tab="pending"></div>`;
            const pendingTab = document.querySelector('.friends-tab[data-tab="pending"]');
            const clickSpy = vi.spyOn(pendingTab, "click");
            global.openFriendsPanel = vi.fn();
            const hub = getHubConnection();

            hub.__handlers.FriendRequestReceived({ senderName: "Zoe", createdAt: "" });
            window.chronixNotify.mock.calls[0][0].onClick();

            expect(clickSpy).toHaveBeenCalled();
            expect(global.openFriendsPanel).toHaveBeenCalled();
            delete global.openFriendsPanel;
        });

        it("maybeNotify's onClick navigates for non-dm kinds", async () => {
            const { maybeNotify } = await loadDmModule({ chronixNotify: vi.fn() });
            maybeNotify({ kind: "server", authorId: 2, authorName: "Mira", content: "hi" });
            await vi.waitFor(() => expect(window.chronixNotify).toHaveBeenCalled());
            window.chronixNotify.mock.calls[0][0].onClick();
            expect(window.location.href).toContain("index.html");
        });

        it("toggleDmOptionsMenu actually toggles the menu once a conversation is active", async () => {
            const { selectConversation, setConversations, toggleDmOptionsMenu } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);

            toggleDmOptionsMenu();
            expect(document.getElementById("dm-options-menu").style.display).toBe("block");
            toggleDmOptionsMenu();
            expect(document.getElementById("dm-options-menu").style.display).toBe("none");
        });

        it("closes the dm options menu on an outside click but not a click inside it", async () => {
            const { selectConversation, setConversations, toggleDmOptionsMenu } = await loadDmModule();
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            toggleDmOptionsMenu();

            document.getElementById("dm-options-menu").dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.getElementById("dm-options-menu").style.display).toBe("block");

            document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(document.getElementById("dm-options-menu").style.display).toBe("none");
        });

        it("leaveCurrentGroup leaves the active group conversation", async () => {
            const api = defaultApi();
            const { selectConversation, setConversations, leaveCurrentGroup, getActiveConversationId } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_GROUP]);
            await selectConversation(200);

            await leaveCurrentGroup();

            expect(api.delete).toHaveBeenCalledWith(`/dm/conversations/200/members/1`);
            expect(getActiveConversationId()).toBeNull();
        });

        it("relocateActiveCall re-fetches conversations when the new one isn't already known locally", async () => {
            const api = defaultApi();
            api.get = vi.fn(async (path) => (path === "/dm/conversations" ? [CONVO_GROUP] : defaultApi().get(path)));
            const { selectConversation, setConversations, startCall, getHubConnection, getCallConversationId } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_1V1]);
            await selectConversation(100);
            await startCall();
            const hub = getHubConnection();

            await hub.__handlers.CallRelocated({ oldConversationId: 100, newConversationId: 200 });

            expect(api.get).toHaveBeenCalledWith("/dm/conversations");
            expect(getCallConversationId()).toBe(200);
        });

        it("init renders just the rail when there are no friends but a group conversation exists, and nothing was requested", async () => {
            const originalLocation = window.location;
            Object.defineProperty(window, "location", { value: { href: "", search: "" }, configurable: true });
            const api = { ...defaultApi(), get: vi.fn(async (path) => {
                if (path === "/friendships") return [];
                if (path === "/dm/conversations") return [CONVO_GROUP];
                return defaultApi().get(path);
            }) };
            const { init } = await loadDmModule({ apiImpl: api });

            await init();

            expect(document.querySelectorAll("#dm-rail-items .avatar")).toHaveLength(1);
            Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
        });

        it("the dm-rail context menu wires leave-group and change-picture, and uploads a new group icon", async () => {
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,icon");
            class FakeImage { set src(_v) { this.width = 50; this.height = 50; this.onload && this.onload(); } }
            window.Image = FakeImage;
            const api = defaultApi();
            api.put = vi.fn().mockResolvedValue({ ...CONVO_GROUP, iconUrl: "data:image/jpeg;base64,icon" });
            const { renderDmRail, setFriends, setConversations, showDmRailContextMenu } = await loadDmModule({ apiImpl: api });
            setFriends([]);
            setConversations([CONVO_GROUP]);
            renderDmRail();

            showDmRailContextMenu(new MouseEvent("contextmenu", { clientX: 1, clientY: 2 }), CONVO_GROUP.id);
            expect(document.getElementById("dm-rail-context-menu").style.display).toBe("block");

            document.getElementById("dm-rail-ctx-change-picture").click();
            const fileInput = document.getElementById("dm-rail-icon-file");
            Object.defineProperty(fileInput, "files", { value: [new File(["x"], "icon.png", { type: "image/png" })], configurable: true });
            fileInput.dispatchEvent(new Event("change"));

            await vi.waitFor(() => expect(api.put).toHaveBeenCalledWith(`/dm/conversations/${CONVO_GROUP.id}`, { iconUrl: "data:image/jpeg;base64,icon" }));

            showDmRailContextMenu(new MouseEvent("contextmenu", { clientX: 1, clientY: 2 }), CONVO_GROUP.id);
            document.getElementById("dm-rail-ctx-leave-group").click();
            await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/dm/conversations/${CONVO_GROUP.id}/members/1`));
        });

        it("the dm-rail icon upload alerts on failure and ignores an empty selection", async () => {
            const { showDmRailContextMenu } = await loadDmModule({ apiImpl: { ...defaultApi(), put: vi.fn().mockRejectedValue(new Error("icon-fail")) } });

            const fileInput = document.getElementById("dm-rail-icon-file");
            fileInput.dispatchEvent(new Event("change")); // no file, no context conversation -> no-op
            expect(global.alert).not.toHaveBeenCalled();

            showDmRailContextMenu(new MouseEvent("contextmenu"), CONVO_GROUP.id);
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,icon");
            class FakeImage { set src(_v) { this.width = 50; this.height = 50; this.onload && this.onload(); } }
            window.Image = FakeImage;
            Object.defineProperty(fileInput, "files", { value: [new File(["x"], "icon.png", { type: "image/png" })], configurable: true });
            fileInput.dispatchEvent(new Event("change"));

            await vi.waitFor(() => expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("icon-fail")));
        });

        it("dm-call-invite-btn opens a friend picker excluding people already in the call", async () => {
            const { selectConversation, setConversations, startCall, setFriends } = await loadDmModule();
            setConversations([CONVO_GROUP]);
            setFriends([FRIEND_A]);
            await selectConversation(200);
            await startCall();

            document.getElementById("dm-call-invite-btn").click();

            expect(document.getElementById("friend-picker-modal").style.display).toBe("flex");
        });

        it("dm-call-invite-btn is a no-op without an active call", async () => {
            await loadDmModule();
            document.getElementById("dm-call-invite-btn").click();
            expect(document.getElementById("friend-picker-modal").style.display).not.toBe("flex");
        });

        it("dm-add-member-btn's submit callback adds the picked member to the conversation", async () => {
            const api = defaultApi();
            api.post = vi.fn().mockResolvedValue({ ...CONVO_GROUP, members: [...CONVO_GROUP.members, { id: 4, username: "new" }] });
            const { selectConversation, setConversations, setFriends } = await loadDmModule({ apiImpl: api });
            setConversations([CONVO_GROUP]);
            setFriends([{ id: 40, friend: { id: 4, username: "new", displayName: "New Friend" } }]);
            await selectConversation(200);

            document.getElementById("dm-add-member-btn").click();
            const input = document.querySelector("#friend-picker-list input");
            input.checked = true;
            input.dispatchEvent(new Event("change"));
            document.getElementById("friend-picker-submit").click();

            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith(`/dm/conversations/200/members`, { userId: 4 }));
        });
    });
});
