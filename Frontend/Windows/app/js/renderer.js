// channelInfo holds in-memory UI state (subtitles) keyed per channel.
const channelInfo = {};

const messagesEl = document.getElementById("chat-messages");
const chatTitleEl = document.getElementById("chat-title");
const chatSubtitleEl = document.getElementById("chat-subtitle");
const chatInputEl = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const memberListEl = document.getElementById("member-list");
const onlineCountEl = document.getElementById("online-count");
const dmListEl = document.getElementById("dm-list");

let activeChannel = "general";

const channelTypingIndicatorEl = document.getElementById("channel-typing-indicator");
const channelTypingUsers = new Map(); // userId -> { username, timer }
let channelTypingOutTimer = null;

function updateChannelTypingIndicator() {
    const names = [...channelTypingUsers.values()].map((u) => u.username);
    if (!names.length) { channelTypingIndicatorEl.style.display = "none"; return; }
    const label = names.length === 1
        ? `<span>${t("chat.typingOne", { name: escapeHtml(names[0]) })}</span>`
        : `<span>${t("chat.typingMany", { names: names.map(escapeHtml).join(", ") })}</span>`;
    channelTypingIndicatorEl.innerHTML = `${label}<div class="typing-dots"><span></span><span></span><span></span></div>`;
    channelTypingIndicatorEl.style.display = "flex";
}

function channelClearTypingUser(userId) {
    const entry = channelTypingUsers.get(userId);
    if (entry) { clearTimeout(entry.timer); channelTypingUsers.delete(userId); }
    updateChannelTypingIndicator();
}

function channelMarkTyping(userId, username) {
    const prev = channelTypingUsers.get(userId);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => channelClearTypingUser(userId), 6000);
    channelTypingUsers.set(userId, { username, timer });
    updateChannelTypingIndicator();
}

// ── Server state (loaded from the backend, no longer hardcoded) ─────────────
let myServers = [];
let activeServerId = null;
let activeServer = null;
let isOwner = false;
let myPermissions = new Set(); // effective permission ids for the current user in the active server
let contextChannelId = null;
let contextChannelName = null;
let pendingChannelType = 0;
let activeChannelId = null;
let msgHub = null;
let attachmentStaging = null; // files picked/dropped, staged until send is actually hit
let serverMembers = []; // members of the active server, used for @-mention autocomplete/highlighting
let reactionsByMessage = {};     // messageId -> [{ id, messageId, userId, username, emoji }]
let incomingRing = null;         // { conversationId, fromUserId } — pending incoming DM call ring on the server view
const renderedMsgIds = new Set();
const CHANNEL_PAGE_SIZE = 20; // messages loaded initially, and per "load more" page while scrolling up
let hasMoreOlderChannelMessages = true;
let isLoadingOlderChannelMessages = false;
const MSG_HUB_URL = API_BASE_URL.replace(/\/api$/, "") + "/hubs/chat";
const serverRailItems = document.getElementById("server-rail-items");
const channelListEl = document.getElementById("channel-list");
const voiceChannelListEl = document.getElementById("voice-channel-list");

function initials(name) {
    return (name || "?").slice(0, 1).toUpperCase();
}

function t(key, vars) {
    return window.ChronixI18n ? ChronixI18n.t(key, vars) : key;
}

function escapeHtml(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "";
    return div.innerHTML;
}

// Replaces a container's content with a centered loading label, or an error
// label plus a Retry button (when onRetry is given) — used for the initial
// page of chat messages / member list, where a bare empty container would
// look like the app just froze.
function renderChatStatus(container, { text, isError, onRetry } = {}) {
    container.innerHTML = "";
    const box = document.createElement("div");
    box.style.cssText = `display:flex; flex-direction:column; align-items:center; gap:10px; padding:32px 16px; text-align:center; color:${isError ? "var(--danger)" : "var(--text-secondary)"};`;
    const label = document.createElement("div");
    label.textContent = text;
    box.appendChild(label);
    if (onRetry) {
        const btn = document.createElement("button");
        btn.className = "btn-secondary";
        btn.textContent = t("action.retry");
        btn.addEventListener("click", onRetry);
        box.appendChild(btn);
    }
    container.appendChild(box);
}

// Shows the server's profile image in the "About this server" banner,
// or falls back to the default CSS gradient when there's no image.
function applyServerBanner(iconUrl) {
    const banner = document.getElementById("server-banner");
    if (!banner) return;
    banner.style.backgroundImage = iconUrl ? `url("${iconUrl}")` : "";
    banner.style.backgroundSize = "cover";
    banner.style.backgroundPosition = "center";
}

// Caches each user's avatar so chats can show profile pictures without
// refetching for every message.
const avatarCache = {};
async function getAvatarUrl(userId) {
    if (userId in avatarCache) return avatarCache[userId];
    try {
        const u = await api.get(`/users/${userId}`);
        avatarCache[userId] = u.avatarUrl || null;
    } catch (_) {
        avatarCache[userId] = null;
    }
    return avatarCache[userId];
}
// Shows initials immediately, then swaps in the profile picture once loaded.
function applyAvatar(avatarEl, userId, name) {
    if (!avatarEl) return;
    avatarEl.textContent = initials(name);
    getAvatarUrl(userId).then((url) => {
        if (url) {
            avatarEl.style.backgroundImage = `url("${url}")`;
            avatarEl.style.backgroundSize = "cover";
            avatarEl.style.backgroundPosition = "center";
            avatarEl.textContent = "";
        }
    });
}

function renderCurrentUser() {
    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (!user) return;

    const displayName = user.displayName || user.username;

    // Prime the cache so the user's own messages show their picture instantly.
    avatarCache[user.id] = user.avatarUrl || null;

    document.querySelectorAll(".profile .avatar, .user-bar .avatar").forEach((el) => {
        if (user.avatarUrl) {
            el.style.backgroundImage = `url("${user.avatarUrl}")`;
            el.style.backgroundSize = "cover";
            el.style.backgroundPosition = "center";
            el.textContent = "";
        } else {
            el.textContent = initials(displayName);
        }
    });

    const profileNameEl = document.querySelector(".profile-name");
    if (profileNameEl) {
        profileNameEl.innerHTML = `${escapeHtml(displayName)} <span class="caret">▾</span>`;
    }

    applyOwnStatus(user.status);
}

// Live presence: update every status dot for a user (DM list, members, friends).
function updatePresenceDots(userId, status) {
    const st = statusInfo(status);
    document.querySelectorAll(`[data-user-id="${userId}"]`).forEach((row) => {
        const sub = row.querySelector(".sub");
        if (sub) sub.innerHTML = `<span class="status-dot ${st.cls}"></span> ${st.label}`;
    });
}

function onPresenceChanged(userId, status) {
    updatePresenceDots(userId, status);
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (me && me.id === userId) {
        localStorage.setItem("chronix_user", JSON.stringify({ ...me, status }));
        applyOwnStatus(status);
    }
}

// Reflects the current user's own status text/colour in the top bar + user bar.
function applyOwnStatus(status) {
    const st = statusInfo(status);
    const topbar = document.querySelector(".profile-status");
    if (topbar) { topbar.className = `profile-status ${st.cls}`; topbar.textContent = st.label; }
    const userbar = document.querySelector(".user-status");
    if (userbar) { userbar.className = `user-status ${st.cls}`; userbar.textContent = st.label; }
}


async function renderDirectMessages() {
    try {
        const friends = await api.get("/friendships");
        dmListEl.innerHTML = "";

        friends.forEach((f) => {
            const name = f.friend.displayName || f.friend.username;
            const st = statusInfo(f.friend.status);
            const el = document.createElement("div");
            el.className = "dm-item";
            el.dataset.userId = f.friend.id;
            el.innerHTML = `
                <div class="avatar" data-color="1"></div>
                <div class="dm-info">
                    <div class="name">${escapeHtml(name)}</div>
                    <div class="sub"><span class="status-dot ${st.cls}"></span> ${st.label}</div>
                </div>
            `;
            applyAvatar(el.querySelector(".avatar"), f.friend.id, name);
            el.addEventListener("click", () => safeNavigate(`html/directmessages/directmessages.html?friendId=${f.friend.id}`));
            dmListEl.appendChild(el);
        });
    } catch (err) {
        dmListEl.innerHTML = `<div class="dm-item">Error loading friends: ${err.message}</div>`;
    }
}

// ── Channel messages (real, backed by the API + realtime hub) ───────────────

function getMsgHub() {
    if (msgHub) return msgHub;
    msgHub = new signalR.HubConnectionBuilder()
        .withUrl(MSG_HUB_URL, { accessTokenFactory: () => localStorage.getItem("chronix_token") })
        .withAutomaticReconnect()
        .build();
    msgHub.on("ReceiveMessage", (msg) => {
        if (msg.channelId === activeChannelId) appendChannelMessage(msg);
    });
    // Per-user push from the backend for every new message in our servers/DMs,
    // independent of which channel group we've joined. This is what drives the
    // top-center toast.
    msgHub.on("ReceiveNotification", (n) => {
        maybeNotify(n);

        // Owner changed for a server we're a member of — keep our local state
        // (rail list, and isOwner/permissions if it's the server we're viewing) in sync.
        if (n && n.kind === "server_owner_transferred") {
            if (n.serverId === activeServerId) {
                const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
                isOwner = !!(me && me.id); // we're only ever notified when *we* became the owner
                if (activeServer) activeServer = { ...activeServer, ownerId: me ? me.id : activeServer.ownerId };
                loadMyPermissions(activeServerId);
            }
            loadServers();
        }

        if (!window.ChronixInbox || !n) return;
        const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
        if (me && n.authorId === me.id) return;
        let label, onClick;
        if (n.kind === "channel") {
            const chEl = channelListEl.querySelector(`.channel[data-channel-id="${n.channelId}"]`);
            const chName = chEl ? chEl.textContent.replace("#", "").trim() : null;
            label = chName ? `#${chName}` : (activeServer?.name || t("notif.serverMessage"));
            onClick = () => { if (chEl) chEl.click(); };
        } else if (n.kind === "dm") {
            label = t("notif.directMessage");
            onClick = () => { window.location.href = `html/directmessages/directmessages.html?friendId=${n.authorId}`; };
        } else if (n.kind === "server_removed") {
            label = t(n.action === "banned" ? "notif.banned" : "notif.kicked", { server: n.serverName });
            onClick = () => {};
        } else if (n.kind === "server_owner_transferred") {
            label = t("notif.nowOwner", { server: n.serverName });
            onClick = () => {};
        } else {
            label = t("notif.generic");
            onClick = () => {};
        }
        ChronixInbox.addItem({ authorName: n.authorName || n.serverName || t("common.unknown"), label, time: n.createdAt, onClick });
    });
    msgHub.on("PresenceChanged", ({ userId, status }) => onPresenceChanged(userId, status));

    msgHub.on("UserTyping", ({ channelId, userId, username }) => {
        if (channelId !== String(activeChannelId)) return;
        const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
        if (me && userId === me.id) return;
        channelMarkTyping(userId, username);
    });
    msgHub.on("UserStoppedTyping", ({ channelId, userId }) => {
        if (channelId !== String(activeChannelId)) return;
        channelClearTypingUser(userId);
    });

    // Live reaction updates for the open channel.
    msgHub.on("ReactionAdded", ({ channelId, reaction }) => {
        if (channelId !== activeChannelId || !reaction) return;
        const arr = reactionsByMessage[reaction.messageId] || (reactionsByMessage[reaction.messageId] = []);
        if (!arr.some((r) => r.id === reaction.id)) arr.push(reaction);
        renderMessageReactions(reaction.messageId);
    });
    msgHub.on("ReactionRemoved", ({ channelId, messageId, userId, emoji }) => {
        if (channelId !== activeChannelId) return;
        const arr = reactionsByMessage[messageId];
        if (!arr) return;
        reactionsByMessage[messageId] = arr.filter((r) => !(r.userId === userId && r.emoji === emoji));
        renderMessageReactions(messageId);
    });

    msgHub.on("FriendRequestReceived", (n) => {
        if (!n) return;
        const navigate = () => {
            const pendingTab = document.querySelector('.friends-tab[data-tab="pending"]');
            if (pendingTab) pendingTab.click();
            if (typeof openFriendsPanel === "function") openFriendsPanel();
        };
        if (window.chronixNotify) {
            chronixNotify({
                title: n.senderName,
                text: t("notif.friendRequestText"),
                avatarName: n.senderName,
                onClick: navigate,
            });
        }
        if (window.ChronixInbox) {
            ChronixInbox.addItem({ authorName: n.senderName, label: t("notif.friendRequestLabel"), time: n.createdAt, onClick: navigate });
        }
    });

    // A server invite was sent to us — refresh the sidebar list live instead of
    // only picking it up on the next reload, and surface it the same way a
    // friend request is (toast + inbox item).
    msgHub.on("ServerInviteReceived", (n) => {
        if (!n) return;
        loadReceivedInvites();
        if (window.chronixNotify) {
            chronixNotify({
                title: n.creatorName,
                text: t("notif.serverInviteText", { server: n.serverName }),
                avatarName: n.creatorName,
                onClick: () => {},
            });
        }
        if (window.ChronixInbox) {
            ChronixInbox.addItem({ authorName: n.creatorName, label: t("notif.serverInviteLabel", { server: n.serverName }), time: n.createdAt, onClick: () => {} });
        }
    });

    // Incoming 1:1/group calls can arrive while we're on the server view (not in
    // any DM). Show the ringing card here too; on accept we hand off to the DM
    // page, which has the full WebRTC machinery to actually join the call.
    msgHub.on("IncomingCallRing", (o) => onIncomingCallRing(o));
    // Caller cancelled before we answered — stop ringing here on the server view.
    msgHub.on("CallEnded", ({ fromUserId }) => {
        if (!incomingRing || String(incomingRing.fromUserId) !== String(fromUserId)) return;
        incomingRing = null;
        if (window.ChronixCallUI) window.ChronixCallUI.hideIncoming();
    });
    return msgHub;
}

function onIncomingCallRing({ conversationId, fromUserId }) {
    incomingRing = { conversationId, fromUserId };
    if (!window.ChronixCallUI) return;
    api.get(`/users/${fromUserId}`)
        .then((u) => window.ChronixCallUI.showIncoming({
            name: u.displayName || u.username,
            avatarUrl: u.avatarUrl || null,
            onAccept: acceptIncomingRing,
            onDecline: declineIncomingRing,
        }))
        .catch(() => window.ChronixCallUI.showIncoming({
            name: `User ${fromUserId}`,
            onAccept: acceptIncomingRing,
            onDecline: declineIncomingRing,
        }));
}

// Hand the accepted ring to the DM page, which has the full WebRTC machinery
// to actually join the call, then navigate there.
function acceptIncomingRing() {
    if (!incomingRing) return;
    const { conversationId, fromUserId } = incomingRing;
    try { sessionStorage.setItem("chronix_incoming_call", JSON.stringify({ conversationId, fromUserId })); } catch (_) {}
    incomingRing = null;
    // The DM overlay page (if open) has its own hub connection and may be
    // ringing independently on the same event — tell it to stand down too,
    // otherwise its ringtone keeps playing underneath while we navigate there.
    window.parent.postMessage({ type: "call-ring-resolved", fromUserId }, "*");
    safeNavigate(`html/directmessages/directmessages.html?friendId=${fromUserId}`, { force: true });
}

function declineIncomingRing() {
    // Tell the caller we declined so their "Calling…" UI clears.
    if (incomingRing) {
        getMsgHub().invoke("EndCall", String(incomingRing.conversationId), String(incomingRing.fromUserId)).catch(() => {});
        // The DM overlay page (if open) has its own hub connection and may be
        // ringing independently on the same event — tell it to stand down too,
        // otherwise its ringtone keeps playing after we've already declined here.
        window.parent.postMessage({ type: "call-ring-resolved", fromUserId: incomingRing.fromUserId }, "*");
    }
    incomingRing = null;
}

// The DM overlay page resolved a ring we're also independently ringing for
// (both frames keep their own hub connection) — stop our own card/tone too.
window.addEventListener("message", ({ data }) => {
    if (!data || data.type !== "call-ring-resolved") return;
    if (!incomingRing || String(incomingRing.fromUserId) !== String(data.fromUserId)) return;
    incomingRing = null;
    if (window.ChronixCallUI) window.ChronixCallUI.hideIncoming();
});

// Pop a top-center toast for an incoming message, unless it's our own or we're
// already looking at that exact channel with the window focused.
function maybeNotify(n) {
    if (!window.chronixNotify || !n) return;
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (me && n.authorId === me.id) return;

    // These carry a serverName instead of an author — show a simple toast, no avatar lookup.
    if (n.kind === "server_removed" || n.kind === "server_owner_transferred") {
        window.chronixNotify({
            title: n.serverName || "Server",
            text: n.kind === "server_owner_transferred"
                ? t("toast.nowOwnerBody")
                : (n.action === "banned" ? t("toast.bannedBody") : t("toast.kickedBody")),
            avatarName: n.serverName,
            onClick: () => {},
        });
        return;
    }

    const mentionsMe = me && Array.isArray(n.mentionedUserIds) && n.mentionedUserIds.includes(me.id);
    // Suppress the channel we're actively viewing while focused — but always
    // surface a mention, even if that channel is open.
    if (n.kind === "channel" && n.channelId === activeChannelId && document.hasFocus() && !mentionsMe) return;

    // "Only notify on mentions" (Settings → Notifications) only makes sense for
    // channel messages — DMs and server events are already addressed to us directly.
    const prefs = window.chronixNotificationPrefs ? window.chronixNotificationPrefs.get() : null;
    if (prefs && prefs.mentionsOnly && n.kind === "channel" && !mentionsMe) return;

    getAvatarUrl(n.authorId).then((url) => {
        window.chronixNotify({
            title: mentionsMe ? t("toast.mentionedTitle", { name: n.authorName }) : n.authorName,
            text: n.content,
            avatarName: n.authorName,
            avatarUrl: url || null,
            onClick: () => {
                if (n.kind === "dm") {
                    safeNavigate(`html/directmessages/directmessages.html?friendId=${n.authorId}`);
                    return;
                }
                const chEl = channelListEl.querySelector(`.channel[data-channel-id="${n.channelId}"]`);
                if (chEl) chEl.click();
            },
        });
    });
}

async function ensureMsgHub() {
    const conn = getMsgHub();
    if (conn.state === signalR.HubConnectionState.Disconnected) await conn.start();
    return conn;
}

// Builds a message row for the channel view without inserting it anywhere,
// so callers can either append (new/live messages) or insert it at a
// specific position (older history paged in above what's currently shown).
function buildChannelMessageEl(msg) {
    const time = new Date(msg.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    const el = document.createElement("div");
    el.className = "message";
    el.dataset.messageId = msg.id;
    el.innerHTML = `
        <div class="avatar" data-color="1"></div>
        <div class="message-content">
            <div class="message-header">
                <span class="author">${escapeHtml(msg.authorName)}</span>
                <span class="time">${time}</span>
            </div>
            <div class="text"></div>
            <div class="attachments"></div>
            <div class="reactions"></div>
        </div>
    `;
    // Render the body with @mentions highlighted (falls back to plain text).
    const textEl = el.querySelector(".text");
    if (window.ChronixMentions) ChronixMentions.renderText(textEl, msg.content, serverMembers);
    else textEl.textContent = msg.content;
    if (window.ChronixCompose) ChronixCompose.renderAttachments(el.querySelector(".attachments"), msg.attachments);
    applyAvatar(el.querySelector(".avatar"), msg.authorId, msg.authorName);
    return el;
}

function appendChannelMessage(msg) {
    if (renderedMsgIds.has(msg.id)) return;
    renderedMsgIds.add(msg.id);
    const el = buildChannelMessageEl(msg);
    messagesEl.appendChild(el);
    renderMessageReactions(msg.id);
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ── Reactions ────────────────────────────────────────────────────────────────
const REACTION_EMOJIS = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"];
let emojiPickerEl = null;

function myUserId() {
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    return me ? me.id : null;
}

// Rebuild the reaction chips (grouped by emoji) + the "add" button for one message.
function renderMessageReactions(messageId) {
    const row = messagesEl.querySelector(`.message[data-message-id="${messageId}"] .reactions`);
    if (!row) return;
    row.innerHTML = "";

    const me = myUserId();
    const list = reactionsByMessage[messageId] || [];
    const groups = {}; // emoji -> { count, mine, who: [names] }
    list.forEach((r) => {
        const g = groups[r.emoji] || (groups[r.emoji] = { count: 0, mine: false, who: [] });
        g.count++;
        g.who.push(r.username);
        if (r.userId === me) g.mine = true;
    });

    Object.keys(groups).forEach((emoji) => {
        const g = groups[emoji];
        const chip = document.createElement("span");
        chip.className = "reaction" + (g.mine ? " mine" : "");
        chip.textContent = `${emoji} ${g.count}`;
        chip.title = g.who.join(", ");
        chip.addEventListener("click", () => toggleReaction(messageId, emoji, g.mine));
        row.appendChild(chip);
    });

    const add = document.createElement("span");
    add.className = "reaction add-reaction";
    add.textContent = "＋";
    add.title = t("chat.addReaction");
    add.addEventListener("click", (e) => openEmojiPicker(e, messageId));
    row.appendChild(add);
}

// Add or remove the current user's reaction; the realtime broadcast updates the UI.
async function toggleReaction(messageId, emoji, mine) {
    if (mine === undefined) {
        const me = myUserId();
        mine = (reactionsByMessage[messageId] || []).some((r) => r.userId === me && r.emoji === emoji);
    }
    try {
        if (mine) {
            await api.delete(`/messages/${messageId}/reactions?emoji=${encodeURIComponent(emoji)}`);
        } else {
            await api.post(`/messages/${messageId}/reactions`, { emoji });
        }
    } catch (err) {
        alert(t("error.reactionFailed", { message: err.message }));
    }
}

function closeEmojiPicker() {
    if (emojiPickerEl) { emojiPickerEl.remove(); emojiPickerEl = null; }
}

function openEmojiPicker(e, messageId) {
    e.stopPropagation();
    closeEmojiPicker();

    emojiPickerEl = document.createElement("div");
    emojiPickerEl.className = "emoji-picker";
    REACTION_EMOJIS.forEach((em) => {
        const opt = document.createElement("span");
        opt.className = "emoji-option";
        opt.textContent = em;
        opt.addEventListener("click", () => { toggleReaction(messageId, em); closeEmojiPicker(); });
        emojiPickerEl.appendChild(opt);
    });
    document.body.appendChild(emojiPickerEl);

    // Position above the "+" button, kept within the viewport.
    const r = e.target.getBoundingClientRect();
    const pw = emojiPickerEl.offsetWidth || 240;
    emojiPickerEl.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pw - 8))}px`;
    emojiPickerEl.style.top = `${Math.max(8, r.top - emojiPickerEl.offsetHeight - 6)}px`;
}

document.addEventListener("click", (e) => {
    if (emojiPickerEl && !emojiPickerEl.contains(e.target)) closeEmojiPicker();
});

// Pages in the next-older chunk of channel history once the user scrolls
// near the top of what's currently loaded. Keeps the scroll position steady
// by measuring the content height before/after prepending the older rows.
async function loadOlderChannelMessages() {
    if (isLoadingOlderChannelMessages || !hasMoreOlderChannelMessages || !activeChannelId) return;
    const oldestEl = messagesEl.querySelector(".message");
    if (!oldestEl) return;

    isLoadingOlderChannelMessages = true;
    const indicator = document.createElement("div");
    indicator.style.cssText = "text-align:center; padding:8px; font-size:12px; color:var(--text-secondary);";
    indicator.textContent = t("common.loading");
    messagesEl.insertBefore(indicator, oldestEl);
    const prevScrollHeight = messagesEl.scrollHeight;
    const prevScrollTop = messagesEl.scrollTop;

    try {
        const older = await api.get(`/messages/channel/${activeChannelId}?before=${oldestEl.dataset.messageId}&limit=${CHANNEL_PAGE_SIZE}`);
        hasMoreOlderChannelMessages = older.length === CHANNEL_PAGE_SIZE;
        // older comes back newest-first; reverse so the oldest lands at the
        // very top, inserting each one just before the (still in place) indicator.
        older.slice().reverse().forEach((msg) => {
            if (renderedMsgIds.has(msg.id)) return;
            renderedMsgIds.add(msg.id);
            const el = buildChannelMessageEl(msg);
            messagesEl.insertBefore(el, indicator);
            renderMessageReactions(msg.id);
        });
        indicator.remove();
        messagesEl.scrollTop = prevScrollTop + (messagesEl.scrollHeight - prevScrollHeight);
    } catch (err) {
        indicator.textContent = t("chat.loadFailed", { message: err.message });
        indicator.style.color = "var(--danger)";
        indicator.style.cursor = "pointer";
        indicator.title = t("action.retry");
        indicator.addEventListener("click", () => { indicator.remove(); loadOlderChannelMessages(); }, { once: true });
        messagesEl.scrollTop = prevScrollTop + (messagesEl.scrollHeight - prevScrollHeight);
    }
    isLoadingOlderChannelMessages = false;
}

messagesEl.addEventListener("scroll", () => {
    if (messagesEl.scrollTop < 150) loadOlderChannelMessages();
});

async function loadChannelMessages(channelId) {
    messagesEl.innerHTML = "";
    renderedMsgIds.clear();
    reactionsByMessage = {};
    hasMoreOlderChannelMessages = true;
    isLoadingOlderChannelMessages = false;
    closeEmojiPicker();
    channelTypingUsers.forEach((e) => clearTimeout(e.timer));
    channelTypingUsers.clear();
    updateChannelTypingIndicator();
    try {
        const conn = await ensureMsgHub();
        // Leave the previous channel group before joining the new one
        if (activeChannelId && activeChannelId !== channelId) {
            try { await conn.invoke("LeaveChannel", String(activeChannelId)); } catch (_) {}
        }
        await conn.invoke("JoinChannel", String(channelId));
    } catch (_) { /* realtime is best-effort */ }

    renderChatStatus(messagesEl, { text: t("common.loading") });
    try {
        const history = await api.get(`/messages/channel/${channelId}?limit=${CHANNEL_PAGE_SIZE}`);
        hasMoreOlderChannelMessages = history.length === CHANNEL_PAGE_SIZE;
        messagesEl.innerHTML = "";
        history.reverse().forEach(appendChannelMessage); // history comes newest-first
    } catch (err) {
        renderChatStatus(messagesEl, { text: t("chat.loadFailed", { message: err.message }), isError: true, onRetry: () => loadChannelMessages(channelId) });
        return;
    }
    try {
        const reactions = await api.get(`/messages/channel/${channelId}/reactions`);
        reactions.forEach((r) => {
            (reactionsByMessage[r.messageId] = reactionsByMessage[r.messageId] || []).push(r);
        });
        Object.keys(reactionsByMessage).forEach((mid) => renderMessageReactions(mid));
    } catch (_) { /* no reactions / ignore */ }
}

async function sendMessage() {
    if (!activeChannelId) return;
    const text = chatInputEl.value.trim();
    const attachments = attachmentStaging ? attachmentStaging.list() : [];
    if (!text && !attachments.length) return;
    chatInputEl.value = "";
    clearTimeout(channelTypingOutTimer);
    channelSendStopTyping();
    try {
        const msg = await api.post("/messages", { channelId: activeChannelId, content: text, attachments });
        appendChannelMessage(msg); // realtime echo with the same id is deduped
        if (attachmentStaging) attachmentStaging.clear();
    } catch (err) {
        if (text) chatInputEl.value = text;
        alert(`Could not send: ${err.message}`);
    }
}

// ── Servers ─────────────────────────────────────────────────────────────────

async function loadServers() {
    try {
        myServers = await api.get("/servers/mine");
    } catch (err) {
        myServers = [];
    }
    renderServerRail();

    // If we arrived from the DM page with ?serverId=, open that server.
    const wantedId = parseInt(new URLSearchParams(window.location.search).get("serverId"), 10);
    if (wantedId) {
        const s = myServers.find((x) => x.id === wantedId);
        if (s) selectServer(s);
    }
}

function renderServerRail() {
    serverRailItems.innerHTML = "";
    myServers.forEach((s) => {
        const el = document.createElement("div");
        el.className = "rail-icon" + (s.id === activeServerId ? " active" : "");
        el.title = s.name;
        if (s.iconUrl) {
            el.style.backgroundImage = `url("${s.iconUrl}")`;
            el.style.backgroundSize = "cover";
            el.style.backgroundPosition = "center";
            el.textContent = "";
        } else {
            el.textContent = initials(s.name);
        }
        el.addEventListener("click", () => selectServer(s));
        el.addEventListener("contextmenu", (e) => showServerContextMenu(e, s));
        serverRailItems.appendChild(el);
    });
}

async function selectServer(server) {
    activeServerId = server.id;
    document.getElementById("open-dm-btn").classList.remove("active");
    renderServerRail();
    showServerView();

    activeServer = server;
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    isOwner = !!(me && server.ownerId === me.id);
    await loadMyPermissions(server.id);

    const nameEl = document.getElementById("server-name-label");
    if (nameEl) nameEl.innerHTML = `${escapeHtml(server.name)} <span class="caret">▾</span>`;
    document.getElementById("server-card-name").textContent = server.name;
    document.getElementById("server-desc").textContent = server.description || "";
    applyServerBanner(server.iconUrl);
    document.getElementById("invite-friends-panel").style.display = "none";

    // Inviting friends stays owner-only; the channel "+" buttons are always visible.
    document.getElementById("add-friends-btn").style.display = isOwner ? "inline-flex" : "none";

    await loadServerMembers(server.id);
    await loadChannels(server.id);
}

async function loadServerMembers(serverId) {
    renderChatStatus(memberListEl, { text: t("common.loading") });
    try {
        const members = await api.get(`/servers/${serverId}/members`);
        renderServerMembers(members);
    } catch (err) {
        renderChatStatus(memberListEl, { text: t("members.loadFailed", { message: err.message }), isError: true, onRetry: () => loadServerMembers(serverId) });
    }
}

// ── Roles, member-role assignment & bans ─────────────────────────────────────

async function loadMyPermissions(serverId) {
    try {
        const perms = await api.get(`/servers/${serverId}/members/me/permissions`);
        myPermissions = new Set(perms);
    } catch (err) {
        myPermissions = new Set();
    }
}

function canManageRoles() { return isOwner || myPermissions.has("administrator"); }
function canAssignRoles() { return isOwner || myPermissions.has("administrator") || myPermissions.has("manage_roles"); }
function canKickMembers() { return isOwner || myPermissions.has("administrator") || myPermissions.has("kick_members"); }
function canBanMembers() { return isOwner || myPermissions.has("administrator") || myPermissions.has("ban_members"); }

const PERMISSION_DEFS = [
    { id: "send_messages",   label: "perm.sendMessages" },
    { id: "delete_messages", label: "perm.deleteMessages" },
    { id: "manage_roles",    label: "perm.manageRoles" },
    { id: "manage_channels", label: "perm.manageChannels" },
    { id: "kick_members",    label: "perm.kickMembers" },
    { id: "ban_members",     label: "perm.banMembers" },
    { id: "create_invite",   label: "perm.createInvite" },
    { id: "manage_server",   label: "perm.manageServer" },
    { id: "administrator",   label: "perm.administrator" },
];

let rolesModalRoles = [];
let rolesModalSelectedRoleId = null;

function openRolesModal(initialTab = "roles") {
    closeServerMenu();
    if (!activeServerId) { alert("Select a server first."); return; }
    document.getElementById("server-roles-modal").style.display = "flex";
    switchRolesModalTab(initialTab);
    loadRolesList();
    renderRolesModalMembers();
}

function closeRolesModal() {
    document.getElementById("server-roles-modal").style.display = "none";
}

function switchRolesModalTab(tab) {
    document.querySelectorAll(".roles-modal-tab").forEach((el) => {
        el.style.background = el.dataset.tab === tab ? "#2a2e44" : "transparent";
    });
    document.querySelectorAll(".roles-modal-panel").forEach((el) => {
        el.style.display = el.dataset.panel === tab ? "block" : "none";
    });
    const titles = { roles: t("roles.tabRoles"), members: t("roles.tabMembers"), bans: t("roles.tabBans") };
    document.getElementById("roles-modal-title").textContent = titles[tab] || "";
    if (tab === "bans") renderBansList();
}

async function loadRolesList() {
    try {
        rolesModalRoles = await api.get(`/roles?serverId=${activeServerId}`);
    } catch (err) {
        rolesModalRoles = [];
    }
    renderRoleList();
}

function renderRoleList() {
    const el = document.getElementById("role-list");
    el.innerHTML = "";
    rolesModalRoles.slice().sort((a, b) => a.position - b.position).forEach((r) => {
        const item = document.createElement("div");
        item.style.cssText = `padding:8px 10px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:8px; font-size:13px; ${r.id === rolesModalSelectedRoleId ? "background:#2a2e44;" : ""}`;
        const dot = document.createElement("span");
        dot.style.cssText = `width:10px; height:10px; border-radius:50%; display:inline-block; background:${r.color};`;
        item.appendChild(dot);
        const label = document.createElement("span");
        label.textContent = r.name + (r.isDefault ? t("roles.defaultSuffix") : "");
        item.appendChild(label);
        item.addEventListener("click", () => selectRole(r.id));
        el.appendChild(item);
    });
    document.getElementById("role-create-btn").style.display = canManageRoles() ? "block" : "none";
}

async function selectRole(roleId) {
    rolesModalSelectedRoleId = roleId;
    renderRoleList();
    const role = rolesModalRoles.find((r) => r.id === roleId);
    if (!role) return;
    let perms = [];
    try { perms = await api.get(`/roles/${roleId}/permissions`); } catch (_) {}
    renderRoleEditor(role, new Set(perms));
}

function renderRoleEditor(role, permSet) {
    const readOnly = !canManageRoles();
    const el = document.getElementById("role-editor");
    el.innerHTML = `
        <label class="settings-label" style="color:#aab; font-size:12px;">Name</label>
        <input id="role-name-input" type="text" maxlength="64" ${readOnly ? "disabled" : ""}
               style="width:100%; padding:8px; border-radius:6px; border:1px solid #3a3f55; background:#2a2e44; color:#fff; box-sizing:border-box; margin-bottom:12px;" />
        <label class="settings-label" style="color:#aab; font-size:12px;">${t("common.color")}</label>
        <input id="role-color-input" type="color" ${readOnly ? "disabled" : ""}
               style="display:block; margin-bottom:14px; width:60px; height:30px; border:none; background:none; cursor:pointer;" />
        <label class="settings-label" style="color:#aab; font-size:12px;">${t("roles.permissions")}</label>
        <div id="role-permissions-list" style="display:flex; flex-direction:column; gap:6px; margin:8px 0 14px;"></div>
        <div id="role-editor-error" style="color:#ff5c5c; font-size:12px; min-height:16px;"></div>
        <div style="display:flex; gap:8px;">
            ${readOnly ? "" : `<button id="role-save-btn" class="btn-primary">${t("common.save")}</button>`}
            ${(!role.isDefault && !readOnly) ? `<button id="role-delete-btn" class="btn-danger-outline">${t("common.delete")}</button>` : ""}
        </div>
    `;
    // Set via properties (not HTML attributes) so role names/colors can never break out of markup.
    document.getElementById("role-name-input").value = role.name;
    document.getElementById("role-color-input").value = role.color;

    const permsListEl = document.getElementById("role-permissions-list");
    PERMISSION_DEFS.forEach((p) => {
        const row = document.createElement("label");
        row.style.cssText = "display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer;";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.dataset.perm = p.id;
        cb.checked = permSet.has(p.id);
        cb.disabled = readOnly;
        row.appendChild(cb);
        const span = document.createElement("span");
        span.textContent = t(p.label);
        row.appendChild(span);
        permsListEl.appendChild(row);
    });

    if (!readOnly) {
        document.getElementById("role-save-btn").addEventListener("click", () => saveRole(role.id));
        const delBtn = document.getElementById("role-delete-btn");
        if (delBtn) delBtn.addEventListener("click", () => deleteRole(role.id));
    }
}

async function saveRole(roleId) {
    const errEl = document.getElementById("role-editor-error");
    const name = document.getElementById("role-name-input").value.trim();
    const color = document.getElementById("role-color-input").value;
    if (name.length < 1) { errEl.textContent = t("error.nameRequired"); return; }
    const role = rolesModalRoles.find((r) => r.id === roleId);
    const checkedPerms = [...document.querySelectorAll('#role-permissions-list input[type="checkbox"]:checked')]
        .map((cb) => cb.dataset.perm);
    try {
        await api.put(`/roles/${roleId}`, { serverId: activeServerId, name, color, position: role.position, isDefault: role.isDefault });
        await api.put(`/roles/${roleId}/permissions`, { permissionIds: checkedPerms });
        await loadRolesList();
        await selectRole(roleId);
    } catch (err) {
        errEl.textContent = t("error.couldNotSave", { message: err.message });
    }
}

async function deleteRole(roleId) {
    if (!confirm(t("confirm.deleteRole"))) return;
    try {
        await api.delete(`/roles/${roleId}`);
        rolesModalSelectedRoleId = null;
        document.getElementById("role-editor").innerHTML = `<div style="color:#8a93a6;">${t("roles.selectOrCreate")}</div>`;
        await loadRolesList();
    } catch (err) {
        alert(t("error.couldNotDeleteRole", { message: err.message }));
    }
}

async function createRole() {
    try {
        const position = rolesModalRoles.length;
        const created = await api.post("/roles", { serverId: activeServerId, name: t("roles.newRoleName"), color: "#5865f2", position, isDefault: false });
        await loadRolesList();
        await selectRole(created.id);
    } catch (err) {
        alert(t("error.couldNotCreateRole", { message: err.message }));
    }
}

async function renderRolesModalMembers() {
    const listEl = document.getElementById("roles-member-list");
    listEl.innerHTML = `<div style="color:var(--text-secondary);">${escapeHtml(t("common.loading"))}</div>`;
    let members = [];
    try {
        members = await api.get(`/servers/${activeServerId}/members`);
    } catch (err) {
        listEl.innerHTML = "";
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex; align-items:center; gap:10px; color:#ff5c5c;";
        const label = document.createElement("span");
        label.textContent = err.message;
        const btn = document.createElement("button");
        btn.className = "btn-secondary";
        btn.style.cssText = "padding:4px 10px; font-size:12px;";
        btn.textContent = t("action.retry");
        btn.addEventListener("click", renderRolesModalMembers);
        wrap.appendChild(label);
        wrap.appendChild(btn);
        listEl.appendChild(wrap);
        return;
    }
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    listEl.innerHTML = "";
    members.forEach((m) => {
        const u = m.user;
        const name = m.nickname || u.displayName || u.username;
        const isOwnerRow = !!(activeServer && u.id === activeServer.ownerId);
        const isSelf = !!(me && u.id === me.id);

        const row = document.createElement("div");
        row.style.cssText = "padding:8px 0; border-bottom:1px solid #2a2e44;";

        const top = document.createElement("div");
        top.style.cssText = "display:flex; align-items:center; gap:10px;";

        const nameWrap = document.createElement("div");
        nameWrap.style.cssText = "flex:1; display:flex; align-items:center; gap:8px;";
        const nameStrong = document.createElement("strong");
        nameStrong.textContent = name;
        nameWrap.appendChild(nameStrong);
        if (isOwnerRow) {
            const badge = document.createElement("span");
            badge.style.cssText = "font-size:11px; color:#f5b942;";
            badge.textContent = "Owner";
            nameWrap.appendChild(badge);
        }
        top.appendChild(nameWrap);

        const actions = document.createElement("div");
        actions.style.cssText = "display:flex; gap:6px;";

        if (!isOwnerRow && canAssignRoles()) {
            const rolesBtn = document.createElement("button");
            rolesBtn.className = "btn-secondary";
            rolesBtn.style.cssText = "font-size:12px; padding:5px 10px;";
            rolesBtn.textContent = t("roles.tabRoles");
            rolesBtn.addEventListener("click", () => toggleMemberRolesEditor(u.id, row));
            actions.appendChild(rolesBtn);
        }
        if (!isOwnerRow && !isSelf && canKickMembers()) {
            const kickBtn = document.createElement("button");
            kickBtn.className = "btn-secondary";
            kickBtn.style.cssText = "font-size:12px; padding:5px 10px;";
            kickBtn.textContent = "Kick";
            kickBtn.addEventListener("click", () => kickMember(u.id, name));
            actions.appendChild(kickBtn);
        }
        if (!isOwnerRow && !isSelf && canBanMembers()) {
            const banBtn = document.createElement("button");
            banBtn.className = "btn-danger-outline";
            banBtn.style.cssText = "font-size:12px; padding:5px 10px;";
            banBtn.textContent = t("action.ban");
            banBtn.addEventListener("click", () => banMember(u.id, name));
            actions.appendChild(banBtn);
        }
        if (!isOwnerRow && !isSelf && isOwner) {
            const ownerBtn = document.createElement("button");
            ownerBtn.className = "btn-secondary";
            ownerBtn.style.cssText = "font-size:12px; padding:5px 10px;";
            ownerBtn.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" style="vertical-align:-1px; margin-right:4px;"><path d="M5 18h14l1-9-5 3-3-5-3 5-5-3z"/></svg>${t("action.makeOwner")}`;
            ownerBtn.addEventListener("click", () => makeOwner(u.id, name));
            actions.appendChild(ownerBtn);
        }
        top.appendChild(actions);
        row.appendChild(top);
        listEl.appendChild(row);
    });
}

async function toggleMemberRolesEditor(userId, rowEl) {
    const existing = rowEl.querySelector(".member-roles-editor");
    if (existing) { existing.remove(); return; }

    const panel = document.createElement("div");
    panel.className = "member-roles-editor";
    panel.style.cssText = "margin:8px 0 4px; padding:10px; background:#181a29; border-radius:8px;";
    panel.innerHTML = `<div style="color:#8a93a6; font-size:12px;">${t("common.loading")}</div>`;
    rowEl.appendChild(panel);

    let assignedRoleIds = [];
    try { assignedRoleIds = await api.get(`/servers/${activeServerId}/members/${userId}/roles`); } catch (_) {}

    const assignable = rolesModalRoles.filter((r) => !r.isDefault);
    panel.innerHTML = "";
    if (assignable.length === 0) {
        panel.innerHTML = `<div style="color:#8a93a6; font-size:12px;">${t("roles.noAssignable")}</div>`;
        return;
    }
    assignable.forEach((r) => {
        const row = document.createElement("label");
        row.style.cssText = "display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; margin-bottom:4px;";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.dataset.roleId = String(r.id);
        cb.checked = assignedRoleIds.includes(r.id);
        row.appendChild(cb);
        const dot = document.createElement("span");
        dot.style.cssText = `width:9px; height:9px; border-radius:50%; display:inline-block; background:${r.color};`;
        row.appendChild(dot);
        const span = document.createElement("span");
        span.textContent = r.name;
        row.appendChild(span);
        panel.appendChild(row);
    });

    const errEl = document.createElement("div");
    errEl.style.cssText = "color:#ff5c5c; font-size:12px; min-height:16px; margin-top:4px;";
    panel.appendChild(errEl);

    const saveBtn = document.createElement("button");
    saveBtn.className = "btn-primary";
    saveBtn.style.cssText = "margin-top:4px; padding:6px 12px; font-size:12px;";
    saveBtn.textContent = t("common.save");
    saveBtn.addEventListener("click", async () => {
        const roleIds = [...panel.querySelectorAll('input[type="checkbox"]:checked')]
            .map((cb) => parseInt(cb.dataset.roleId, 10));
        try {
            await api.put(`/servers/${activeServerId}/members/${userId}/roles`, { roleIds });
            panel.remove();
        } catch (err) {
            errEl.textContent = t("error.couldNotSaveRoles", { message: err.message });
        }
    });
    panel.appendChild(saveBtn);
}

async function kickMember(userId, name) {
    if (!confirm(t("confirm.kickMember", { name }))) return;
    try {
        await api.delete(`/servers/${activeServerId}/members/${userId}`);
        await renderRolesModalMembers();
        await loadServerMembers(activeServerId);
    } catch (err) {
        alert(t("error.couldNotKick", { message: err.message }));
    }
}

async function banMember(userId, name) {
    if (!confirm(t("confirm.banMember", { name }))) return;
    try {
        await api.post(`/servers/${activeServerId}/bans/${userId}`, {});
        await renderRolesModalMembers();
        await loadServerMembers(activeServerId);
        await renderBansList();
    } catch (err) {
        alert(t("error.couldNotBan", { message: err.message }));
    }
}

async function makeOwner(userId, name) {
    if (!confirm(t("confirm.transferOwnership", { name }))) return;
    try {
        const updated = await api.put(`/servers/${activeServerId}/owner`, { newOwnerId: userId });
        activeServer = { ...activeServer, ownerId: updated.ownerId };
        isOwner = false;
        await loadMyPermissions(activeServerId);
        await renderRolesModalMembers();
        await loadServerMembers(activeServerId);
    } catch (err) {
        alert(t("error.couldNotTransferOwnership", { message: err.message }));
    }
}

async function renderBansList() {
    const listEl = document.getElementById("server-bans-list");
    if (!canBanMembers()) {
        listEl.innerHTML = `<div style="color:#8a93a6;">${t("roles.noBansPermission")}</div>`;
        return;
    }
    let bans = [];
    try {
        bans = await api.get(`/servers/${activeServerId}/bans`);
    } catch (err) {
        listEl.innerHTML = `<div style="color:#ff5c5c;">${escapeHtml(err.message)}</div>`;
        return;
    }
    if (bans.length === 0) {
        listEl.innerHTML = `<div style="color:#8a93a6;">${t("roles.noBannedUsers")}</div>`;
        return;
    }
    listEl.innerHTML = "";
    bans.forEach((b) => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex; align-items:center; justify-content:space-between; padding:8px 0; border-bottom:1px solid #2a2e44;";

        const info = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = b.username;
        info.appendChild(strong);
        if (b.reason) {
            const reasonEl = document.createElement("div");
            reasonEl.style.cssText = "font-size:12px; color:#8a93a6;";
            reasonEl.textContent = b.reason;
            info.appendChild(reasonEl);
        }
        row.appendChild(info);

        const unbanBtn = document.createElement("button");
        unbanBtn.className = "btn-secondary";
        unbanBtn.style.cssText = "font-size:12px; padding:5px 10px;";
        unbanBtn.textContent = t("action.unban");
        unbanBtn.addEventListener("click", async () => {
            try {
                await api.delete(`/servers/${activeServerId}/bans/${b.userId}`);
                await renderBansList();
            } catch (err) {
                alert(t("error.couldNotUnban", { message: err.message }));
            }
        });
        row.appendChild(unbanBtn);

        listEl.appendChild(row);
    });
}

function renderServerMembers(members) {
    serverMembers = members; // remember them for @-mention autocomplete + highlighting
    memberListEl.innerHTML = "";
    members.forEach((m) => {
        const u = m.user;
        const name = m.nickname || u.displayName || u.username;
        const st = statusInfo(u.status);
        const el = document.createElement("div");
        el.className = "member";
        el.dataset.userId = u.id;
        el.innerHTML = `
            <div class="avatar" data-color="1"></div>
            <div class="member-info">
                <div class="name">${escapeHtml(name)}</div>
                <div class="sub"><span class="status-dot ${st.cls}"></span> ${st.label}</div>
            </div>
        `;
        applyAvatar(el.querySelector(".avatar"), u.id, name);
        memberListEl.appendChild(el);
    });
    // Member count is now driven by real data, not a hardcoded number.
    onlineCountEl.textContent = members.length;
    document.getElementById("stat-members").textContent = members.length;
}

// Electron's renderer has no window.prompt(), so server creation uses a modal.
// Reads an image file and scales it to a small data URL so it fits in the
// server's IconUrl without bloating the database.
function fileToIconDataUrl(file, maxSize = 128) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                canvas.getContext("2d").drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL("image/jpeg", 0.85));
            };
            img.onerror = reject;
            img.src = reader.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function openCreateServerModal() {
    document.getElementById("create-server-name").value = "";
    document.getElementById("create-server-icon").value = "";
    document.getElementById("create-server-error").textContent = "";
    document.getElementById("create-server-modal").style.display = "flex";
    document.getElementById("create-server-name").focus();
}

function closeCreateServerModal() {
    document.getElementById("create-server-modal").style.display = "none";
}

async function submitCreateServer() {
    const errEl = document.getElementById("create-server-error");
    const name = document.getElementById("create-server-name").value.trim();
    if (name.length < 2) {
        errEl.textContent = "Name must be at least 2 characters.";
        return;
    }
    try {
        const file = document.getElementById("create-server-icon").files[0];
        const iconUrl = file ? await fileToIconDataUrl(file) : null;
        const server = await api.post("/servers", { name, isPublic: false, iconUrl });
        closeCreateServerModal();
        await loadServers();
        selectServer(server);
    } catch (err) {
        errEl.textContent = `Could not create: ${err.message}`;
    }
}

// Toggle a small panel that lists friends who aren't members yet, each with an Invite button.
async function toggleInviteFriends() {
    if (!activeServerId) return;
    const panel = document.getElementById("invite-friends-panel");
    if (panel.style.display === "block") {
        panel.style.display = "none";
        return;
    }
    panel.style.display = "block";
    panel.innerHTML = `<div class="member">Loading…</div>`;

    try {
        const [friends, members] = await Promise.all([
            api.get("/friendships"),
            api.get(`/servers/${activeServerId}/members`),
        ]);
        const memberIds = new Set(members.map((m) => m.user.id));
        const invitable = friends.filter((f) => !memberIds.has(f.friend.id));

        if (!invitable.length) {
            panel.innerHTML = `<div class="member">All friends are already members.</div>`;
            return;
        }

        panel.innerHTML = "";
        invitable.forEach((f) => {
            const name = f.friend.displayName || f.friend.username;
            const row = document.createElement("div");
            row.className = "member";
            row.innerHTML = `
                <div class="avatar" data-color="1">${initials(name)}</div>
                <div class="member-info"><div class="name">${escapeHtml(name)}</div></div>
            `;
            const btn = document.createElement("button");
            btn.className = "add-friend-submit";
            btn.textContent = "Invite";
            btn.addEventListener("click", async () => {
                btn.disabled = true;
                btn.textContent = "…";
                try {
                    await api.post(`/servers/${activeServerId}/invites/send`, { targetUserId: f.friend.id });
                    btn.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px; margin-right:4px;"><path d="M20 6 9 17l-5-5" /></svg>Invited`;
                } catch (err) {
                    btn.disabled = false;
                    btn.textContent = "Invite";
                    alert(`Could not invite: ${err.message}`);
                }
            });
            row.appendChild(btn);
            panel.appendChild(row);
        });
    } catch (err) {
        panel.innerHTML = `<div class="member">Error: ${escapeHtml(err.message)}</div>`;
    }
}

// ── Server invites the current user has received ────────────────────────────

async function loadReceivedInvites() {
    const el = document.getElementById("server-invites");
    try {
        const invites = await api.get("/invites/received");
        el.innerHTML = "";
        invites.forEach((inv) => {
            const box = document.createElement("div");
            box.className = "invite-banner";
            box.style.cssText = "background:var(--bg-elevated);border:1px solid var(--surface-soft);color:var(--text);padding:8px 12px;border-radius:8px;margin-bottom:8px;font-size:13px;";
            box.innerHTML = `<div style="margin-bottom:6px;"><strong>${escapeHtml(inv.creatorName)}</strong> invited you to <strong>${escapeHtml(inv.serverName)}</strong></div>`;

            const actions = document.createElement("div");
            actions.style.cssText = "display:flex; gap:6px;";

            const accept = document.createElement("button");
            accept.className = "add-friend-submit";
            accept.textContent = "Accept";
            accept.addEventListener("click", () => acceptServerInvite(inv.id));

            const decline = document.createElement("button");
            decline.className = "btn-danger-outline";
            decline.textContent = "Decline";
            decline.addEventListener("click", () => declineServerInvite(inv.id));

            actions.appendChild(accept);
            actions.appendChild(decline);

            box.appendChild(actions);
            el.appendChild(box);
        });
    } catch (err) {
        // Non-fatal: just show nothing.
    }
}

async function acceptServerInvite(id) {
    try {
        const server = await api.post(`/invites/${id}/accept`);
        await loadServers();
        await loadReceivedInvites();
        if (server && server.id) selectServer(server);
    } catch (err) {
        alert(`Could not accept invite: ${err.message}`);
    }
}

async function declineServerInvite(id) {
    try {
        await api.delete(`/invites/${id}/decline`);
        await loadReceivedInvites();
    } catch (err) {
        alert(`Could not decline invite: ${err.message}`);
    }
}

// ── Channels ──────────────────────────────────────────────────────────────

async function loadChannels(serverId) {
    try {
        const list = await api.get(`/servers/${serverId}/channels`);
        renderChannels(list);
    } catch (err) {
        channelListEl.innerHTML = `<div class="channel">Error: ${escapeHtml(err.message)}</div>`;
    }
}

function renderChannels(list) {
    // The API serializes ChannelType as a string ("Text"/"Voice"); accept the
    // numeric form too in case that ever changes.
    const isText  = (c) => c.type === "Text"  || c.type === 0;
    const isVoice = (c) => c.type === "Voice" || c.type === 1;
    const text  = list.filter(isText).sort((a, b) => a.position - b.position);
    const voice = list.filter(isVoice).sort((a, b) => a.position - b.position);

    channelListEl.innerHTML = "";
    text.forEach((ch) => {
        const el = document.createElement("div");
        el.className = "channel";
        el.dataset.channelId = ch.id;
        el.innerHTML = `<span class="hash">#</span> ${escapeHtml(ch.name)}`;
        el.addEventListener("click", () => selectTextChannel(ch));
        el.addEventListener("contextmenu", (e) => showChannelContextMenu(e, ch));
        channelListEl.appendChild(el);
    });

    voiceChannelListEl.innerHTML = "";
    voice.forEach((ch) => {
        const group = document.createElement("div");
        group.className = "voice-channel-group";
        group.dataset.voiceChannel = String(ch.id);

        const chEl = document.createElement("div");
        chEl.className = "channel voice";
        chEl.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" /></svg>${escapeHtml(ch.name)}`;
        chEl.addEventListener("click", () => {
            if (typeof currentVoiceChannelId !== "undefined" && currentVoiceChannelId === String(ch.id)) {
                leaveVoiceChannel();
            } else {
                joinVoiceChannel(String(ch.id), ch.name, false);
            }
        });

        chEl.addEventListener("contextmenu", (e) => showChannelContextMenu(e, ch));

        const parts = document.createElement("div");
        parts.className = "voice-participants";
        group.appendChild(chEl);
        group.appendChild(parts);
        voiceChannelListEl.appendChild(group);
    });

    if (text.length) {
        selectTextChannel(text[0]);
    } else {
        chatTitleEl.textContent = "No channels yet";
        chatSubtitleEl.textContent = isOwner ? "Create one with the + button." : "";
        messagesEl.innerHTML = "";
    }
}

function selectTextChannel(ch) {
    activeChannel = `c${ch.id}`;
    activeChannelId = ch.id;
    channelListEl.querySelectorAll(".channel").forEach((el) =>
        el.classList.toggle("active", el.dataset.channelId === String(ch.id)));
    chatTitleEl.textContent = `# ${ch.name}`;
    chatSubtitleEl.textContent = ch.topic || "";
    chatInputEl.placeholder = `Message #${ch.name}`;
    loadChannelMessages(ch.id);
}

// Electron has no window.prompt(), so channel creation uses a modal too.
function openCreateChannelModal(type) {
    if (!activeServerId) return;
    pendingChannelType = type;
    document.getElementById("create-channel-title").textContent =
        type === 1 ? t("channels.createVoice") : t("channels.createText");
    document.getElementById("create-channel-name").value = "";
    document.getElementById("create-channel-error").textContent = "";
    document.getElementById("create-channel-modal").style.display = "flex";
    document.getElementById("create-channel-name").focus();
}

function closeCreateChannelModal() {
    document.getElementById("create-channel-modal").style.display = "none";
}

async function submitCreateChannel() {
    const errEl = document.getElementById("create-channel-error");
    const name = document.getElementById("create-channel-name").value.trim();
    if (name.length < 1) {
        errEl.textContent = "Enter a channel name.";
        return;
    }
    try {
        await api.post(`/servers/${activeServerId}/channels`, { name, type: pendingChannelType });
        closeCreateChannelModal();
        await loadChannels(activeServerId);
    } catch (err) {
        errEl.textContent = `Could not create: ${err.message}`;
    }
}

sendBtn.addEventListener("click", sendMessage);
chatInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendMessage();
});

function channelSendStopTyping() {
    if (!activeChannelId) return;
    getMsgHub().invoke("StopTyping", String(activeChannelId)).catch(() => {});
}

chatInputEl.addEventListener("input", () => {
    if (!activeChannelId) return;
    clearTimeout(channelTypingOutTimer);
    getMsgHub().invoke("StartTyping", String(activeChannelId)).catch(() => {});
    channelTypingOutTimer = setTimeout(channelSendStopTyping, 4000);
});

// @-mention autocomplete in the channel composer. When the popup is open it
// swallows Enter/Tab itself (capture-phase), so they won't also send the message.
if (window.ChronixMentions) {
    ChronixMentions.attachAutocomplete({ input: chatInputEl, getMembers: () => serverMembers });
}

// Emoji insertion + file attachment from the composer buttons, and dropping
// files from Explorer straight onto the chat. Picked/dropped files are staged
// above the input — they only actually send once the user hits send.
if (window.ChronixCompose) {
    attachmentStaging = ChronixCompose.createAttachmentStaging(document.getElementById("attachment-preview"));
    ChronixCompose.attachEmojiButton(document.getElementById("emoji-btn"), chatInputEl);
    ChronixCompose.attachFileButton(document.getElementById("attach-btn"), (att) => attachmentStaging.add(att));
    ChronixCompose.attachDropZone(document.querySelector(".chat-area"), (att) => attachmentStaging.add(att));
    if (window.ChronixGif) ChronixGif.attachGifButton(document.getElementById("gif-btn"), (att) => attachmentStaging.add(att));
}

document.getElementById("open-settings-btn").addEventListener("click", () => {
    sessionStorage.setItem("chronix_settings_return", "index.html");
    safeNavigate("html/settings/settings.html");
});

// Profile dropdown (top right) → Settings (more entries can be added later).
document.getElementById("profile-btn").addEventListener("click", (e) => {
    if (e.target.closest("#profile-menu")) return; // clicks inside the menu are handled separately
    const menu = document.getElementById("profile-menu");
    menu.style.display = menu.style.display === "block" ? "none" : "block";
});
document.getElementById("profile-settings-btn").addEventListener("click", () => {
    sessionStorage.setItem("chronix_settings_return", "index.html");
    safeNavigate("html/settings/settings.html");
});

// ── Automatic presence (online on connect, away on idle) + manual override ───
let manualHold = false; // true when the user manually picked Busy/Offline
let idleTimer = null;
const IDLE_MS = 5 * 60 * 1000; // go Away after 5 min of no activity

async function setPresence(status) {
    try {
        const conn = await ensureMsgHub();
        await conn.invoke("UpdatePresence", status); // server persists + broadcasts
    } catch (_) { /* offline; will sync on reconnect */ }
}

function resetIdleTimer() {
    clearTimeout(idleTimer);
    if (manualHold) return;
    idleTimer = setTimeout(() => { if (!manualHold) setPresence(2); }, IDLE_MS); // → Away (Idle)
}

function onActivity() {
    if (manualHold) return;
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (me && me.status === 2) setPresence(1); // was auto-Away → back Online
    resetIdleTimer();
}

// Manual status pick from the profile dropdown.
document.querySelectorAll(".profile-status-opt").forEach((opt) => {
    opt.addEventListener("click", () => {
        const status = parseInt(opt.dataset.status, 10);
        document.getElementById("profile-menu").style.display = "none";
        manualHold = status === 0 || status === 3; // Offline/Busy = hold (no auto idle/online)
        setPresence(status);
        if (!manualHold) resetIdleTimer();
    });
});

["mousemove", "keydown", "mousedown", "touchstart", "wheel"].forEach((ev) =>
    document.addEventListener(ev, onActivity, { passive: true }));

// Connect the hub on load so the user shows online automatically, then arm idle.
const __ensureHubPromise = ensureMsgHub().then(resetIdleTimer).catch(() => {});
document.addEventListener("click", (e) => {
    const menu = document.getElementById("profile-menu");
    const btn = document.getElementById("profile-btn");
    if (menu && menu.style.display === "block" && !btn.contains(e.target)) menu.style.display = "none";
});

document.getElementById("open-dm-btn").addEventListener("click", () => {
    safeNavigate("html/directmessages/directmessages.html");
});

document.getElementById("voice-mute-btn").addEventListener("click", (e) => {
    setVoiceMuted(!voiceMuted);
    e.currentTarget.classList.toggle("active", voiceMuted);
});

document.getElementById("voice-deafen-btn").addEventListener("click", (e) => {
    setVoiceDeafened(!voiceDeafened);
    e.currentTarget.classList.toggle("active", voiceDeafened);
});

document.getElementById("voice-disconnect-btn").addEventListener("click", () => leaveVoiceChannel());

// ── Server menu: edit name, delete channel, delete server (owner only) ───────

function toggleServerMenu() {
    if (!activeServerId) { alert("Select a server first."); return; }
    // The menu always opens; the backend enforces owner-only edit/delete.
    const menu = document.getElementById("server-menu");
    menu.style.display = menu.style.display === "block" ? "none" : "block";
}

function closeServerMenu() {
    const menu = document.getElementById("server-menu");
    if (menu) menu.style.display = "none";
}

function openEditServerModal() {
    closeServerMenu();
    if (!activeServer) return;
    document.getElementById("edit-server-name").value = activeServer.name;
    document.getElementById("edit-server-icon").value = "";
    document.getElementById("edit-server-error").textContent = "";
    document.getElementById("edit-server-modal").style.display = "flex";
    document.getElementById("edit-server-name").focus();
}

function closeEditServerModal() {
    document.getElementById("edit-server-modal").style.display = "none";
}

async function submitEditServer() {
    const errEl = document.getElementById("edit-server-error");
    const name = document.getElementById("edit-server-name").value.trim();
    if (name.length < 2) { errEl.textContent = "Name must be at least 2 characters."; return; }
    try {
        const file = document.getElementById("edit-server-icon").files[0];
        const body = { name };
        if (file) body.iconUrl = await fileToIconDataUrl(file);
        const updated = await api.put(`/servers/${activeServerId}`, body);
        closeEditServerModal();
        activeServer = { ...activeServer, name: updated.name, iconUrl: updated.iconUrl };
        document.getElementById("server-name-label").innerHTML = `${escapeHtml(updated.name)} <span class="caret">▾</span>`;
        document.getElementById("server-card-name").textContent = updated.name;
        applyServerBanner(updated.iconUrl);
        await loadServers(); // refresh the rail labels
    } catch (err) {
        errEl.textContent = `Could not save: ${err.message}`;
    }
}

async function deleteCurrentChannel() {
    closeServerMenu();
    if (!activeChannelId) { alert("No channel selected."); return; }
    if (!confirm("Delete the current channel? This cannot be undone.")) return;
    try {
        await api.delete(`/channels/${activeChannelId}`);
        await loadChannels(activeServerId);
    } catch (err) {
        alert(`Could not delete channel: ${err.message}`);
    }
}

// Fully clears every piece of server-view UI back to the "no server selected"
// state — and swaps in a dedicated empty-state screen instead of just an empty
// version of the in-server layout, so it doesn't look like you're still half
// inside a server.
function resetServerView() {
    activeServerId = null;
    activeServer = null;
    activeChannelId = null;
    isOwner = false;
    myPermissions = new Set();

    document.getElementById("server-name-label").innerHTML = `${t("server.noneSelected")} <span class="caret">▾</span>`;
    document.getElementById("channel-sections").style.display = "none";
    document.getElementById("channel-list").innerHTML = "";
    if (document.getElementById("voice-channel-list")) document.getElementById("voice-channel-list").innerHTML = "";
    messagesEl.innerHTML = "";
    memberListEl.innerHTML = "";

    chatTitleEl.textContent = "";
    chatSubtitleEl.textContent = "";
    document.getElementById("server-card-name").textContent = t("server.noneSelected");
    document.getElementById("server-desc").textContent = "";
    document.getElementById("stat-members").textContent = "0";
    onlineCountEl.textContent = "0";
    applyServerBanner(null);
    document.getElementById("add-friends-btn").style.display = "none";

    document.getElementById("chat-header").style.display = "none";
    document.getElementById("chat-messages").style.display = "none";
    document.getElementById("chat-input-bar").style.display = "none";
    // Server invites (pending "you've been invited" cards) stay visible either
    // way — only the "About this server" card underneath is server-specific.
    document.getElementById("server-info-panel").style.display = "none";
    document.getElementById("empty-state").style.display = "flex";
}

// Inverse of resetServerView: swaps the empty-state screen back out for the
// real chat header/messages/input/sidebar once a server is actually open.
function showServerView() {
    document.getElementById("empty-state").style.display = "none";
    document.getElementById("chat-header").style.display = "flex";
    document.getElementById("chat-messages").style.display = "flex";
    document.getElementById("chat-input-bar").style.display = "flex";
    document.getElementById("server-info-panel").style.display = "block";
    document.getElementById("channel-sections").style.display = "block";
}

async function leaveServer() {
    closeServerMenu();
    if (!activeServerId) return;
    const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (!me) return;
    const label = activeServer ? activeServer.name : t("server.thisServer");
    const warning = isOwner
        ? t("server.leaveConfirmOwner", { label })
        : t("server.leaveConfirm", { label });
    if (!confirm(warning)) return;
    try {
        await api.delete(`/servers/${activeServerId}/members/${me.id}`);
        resetServerView();
        await loadServers();
    } catch (err) {
        alert(t("error.couldNotLeaveServer", { message: err.message }));
    }
}

async function deleteServer() {
    closeServerMenu();
    if (!activeServerId) return;
    const label = activeServer ? activeServer.name : t("server.thisServer");
    if (!confirm(t("confirm.deleteServer", { label }))) return;
    try {
        await api.delete(`/servers/${activeServerId}`);
        resetServerView();
        await loadServers();
    } catch (err) {
        alert(t("error.couldNotDeleteServer", { message: err.message }));
    }
}

// ── Right-click context menus (server icon / channel) ───────────────────────

function positionContextMenu(menu, e) {
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;
    menu.style.display = "block";
}

function closeContextMenus() {
    const s = document.getElementById("server-context-menu");
    const c = document.getElementById("channel-context-menu");
    if (s) s.style.display = "none";
    if (c) c.style.display = "none";
}

function showServerContextMenu(e, server) {
    e.preventDefault();
    closeContextMenus();
    closeServerMenu();
    selectServer(server); // make it active so edit/delete target this server
    positionContextMenu(document.getElementById("server-context-menu"), e);
}

function showChannelContextMenu(e, ch) {
    e.preventDefault();
    closeContextMenus();
    closeServerMenu();
    contextChannelId = ch.id;
    contextChannelName = ch.name;
    positionContextMenu(document.getElementById("channel-context-menu"), e);
}

async function deleteContextChannel() {
    closeContextMenus();
    if (!contextChannelId) return;
    if (!confirm(`Delete channel "${contextChannelName}"? This cannot be undone.`)) return;
    try {
        await api.delete(`/channels/${contextChannelId}`);
        await loadChannels(activeServerId);
    } catch (err) {
        alert(`Could not delete channel: ${err.message}`);
    }
}

function openRenameChannelModal() {
    closeContextMenus();
    if (!contextChannelId) return;
    document.getElementById("rename-channel-name").value = contextChannelName || "";
    document.getElementById("rename-channel-error").textContent = "";
    document.getElementById("rename-channel-modal").style.display = "flex";
    document.getElementById("rename-channel-name").focus();
}

function closeRenameChannelModal() {
    document.getElementById("rename-channel-modal").style.display = "none";
}

async function submitRenameChannel() {
    const errEl = document.getElementById("rename-channel-error");
    const name = document.getElementById("rename-channel-name").value.trim();
    if (name.length < 1) { errEl.textContent = "Enter a channel name."; return; }
    try {
        await api.put(`/channels/${contextChannelId}`, { name });
        closeRenameChannelModal();
        await loadChannels(activeServerId);
    } catch (err) {
        errEl.textContent = `Could not rename: ${err.message}`;
    }
}

document.getElementById("ctx-server-edit").addEventListener("click", () => { closeContextMenus(); openEditServerModal(); });
document.getElementById("ctx-server-delete").addEventListener("click", () => { closeContextMenus(); deleteServer(); });
document.getElementById("ctx-channel-rename").addEventListener("click", openRenameChannelModal);
document.getElementById("ctx-channel-delete").addEventListener("click", deleteContextChannel);
document.getElementById("rename-channel-submit").addEventListener("click", submitRenameChannel);
document.getElementById("rename-channel-cancel").addEventListener("click", closeRenameChannelModal);
document.getElementById("rename-channel-name").addEventListener("keydown", (e) => { if (e.key === "Enter") submitRenameChannel(); });

// Close context menus on a normal click, or on a right-click that isn't on a server/channel.
document.addEventListener("click", closeContextMenus);
document.addEventListener("contextmenu", (e) => {
    if (!e.target.closest(".rail-icon") && !e.target.closest(".channel")) closeContextMenus();
});

document.getElementById("server-options-btn").addEventListener("click", toggleServerMenu);
document.getElementById("server-edit-btn").addEventListener("click", openEditServerModal);
document.getElementById("channel-delete-btn").addEventListener("click", deleteCurrentChannel);
document.getElementById("server-delete-btn").addEventListener("click", deleteServer);
document.getElementById("server-leave-btn").addEventListener("click", leaveServer);
document.getElementById("server-roles-btn").addEventListener("click", () => openRolesModal("roles"));
document.getElementById("edit-server-submit").addEventListener("click", submitEditServer);
document.getElementById("edit-server-cancel").addEventListener("click", closeEditServerModal);
document.getElementById("edit-server-name").addEventListener("keydown", (e) => { if (e.key === "Enter") submitEditServer(); });

document.getElementById("roles-modal-close").addEventListener("click", closeRolesModal);
document.querySelectorAll(".roles-modal-tab").forEach((el) => {
    el.addEventListener("click", () => switchRolesModalTab(el.dataset.tab));
});
document.getElementById("role-create-btn").addEventListener("click", createRole);
document.getElementById("server-roles-modal").addEventListener("click", (e) => {
    if (e.target.id === "server-roles-modal") closeRolesModal();
});

// Close the server menu when clicking elsewhere.
document.addEventListener("click", (e) => {
    const menu = document.getElementById("server-menu");
    const btn = document.getElementById("server-options-btn");
    if (menu && menu.style.display === "block" && !menu.contains(e.target) && !btn.contains(e.target)) {
        menu.style.display = "none";
    }
});

document.getElementById("add-server-btn").addEventListener("click", openCreateServerModal);
document.getElementById("empty-state-create-btn").addEventListener("click", openCreateServerModal);
document.getElementById("add-friends-btn").addEventListener("click", toggleInviteFriends);
document.getElementById("header-members-btn").addEventListener("click", toggleInviteFriends);
document.getElementById("create-server-submit").addEventListener("click", submitCreateServer);
document.getElementById("create-server-cancel").addEventListener("click", closeCreateServerModal);
document.getElementById("create-server-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitCreateServer();
});

document.getElementById("add-text-channel-btn").addEventListener("click", () => openCreateChannelModal(0));
document.getElementById("add-voice-channel-btn").addEventListener("click", () => openCreateChannelModal(1));
document.getElementById("create-channel-submit").addEventListener("click", submitCreateChannel);
document.getElementById("create-channel-cancel").addEventListener("click", closeCreateChannelModal);
document.getElementById("create-channel-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitCreateChannel();
});

async function safeNavigate(url, { force = false } = {}) {
    if (window.parent !== window) {
        // Shell mode: voice stays alive in this frame while the overlay shows the new page
        window.parent.postMessage({ type: 'navigate', url }, '*');
        return;
    }
    // Standalone / dev fallback
    if (window.ChronixVoice && window.ChronixVoice.isActive()) {
        if (!force && !confirm(t("confirm.leaveVoice"))) return;
        try { await window.ChronixVoice.leave(); } catch (_) {}
    }
    window.location.href = url;
}

document.getElementById("dm-show-all-btn").addEventListener("click", () => {
    safeNavigate("html/directmessages/directmessages.html");
});

// ── Topbar quick search (Ctrl/Cmd+K) ─────────────────────────────────────────
// Client-side only — there's no backend search endpoint yet, so this filters
// whatever's already loaded: my servers, the active server's channels, and DMs.
if (window.ChronixSearch) {
    ChronixSearch.attach(document.querySelector(".search"), (query) => {
        const q = query.toLowerCase();
        const results = [];

        myServers
            .filter((s) => s.name.toLowerCase().includes(q))
            .forEach((s) => results.push({
                icon: initials(s.name),
                label: s.name,
                sub: "Server",
                onSelect: () => selectServer(s),
            }));

        if (activeServerId) {
            [...channelListEl.querySelectorAll(".channel"), ...voiceChannelListEl.querySelectorAll(".channel")]
                .filter((el) => el.textContent.toLowerCase().includes(q))
                .forEach((el) => results.push({
                    icon: "#",
                    label: el.textContent.replace(/^#/, "").trim(),
                    sub: activeServer ? activeServer.name : "Channel",
                    onSelect: () => el.click(),
                }));
        }

        dmListEl.querySelectorAll(".dm-item[data-user-id]")
            .forEach((el) => {
                const name = el.querySelector(".name")?.textContent || "";
                if (!name.toLowerCase().includes(q)) return;
                results.push({
                    icon: initials(name),
                    label: name,
                    sub: "Direct Message",
                    onSelect: () => safeNavigate(`html/directmessages/directmessages.html?friendId=${el.dataset.userId}`),
                });
            });

        return results;
    });
}

renderCurrentUser();
const __renderDMsPromise = renderDirectMessages();
const __loadServersPromise = loadServers();
const __loadInvitesPromise = loadReceivedInvites();
if (window.ChronixInbox) ChronixInbox.init(document.getElementById("inbox-btn"));

const __initPromise = Promise.all([__renderDMsPromise, __loadServersPromise, __loadInvitesPromise, __ensureHubPromise]);

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        initials, t, escapeHtml, applyServerBanner, getAvatarUrl, applyAvatar, renderCurrentUser,
        updatePresenceDots, onPresenceChanged, applyOwnStatus, renderDirectMessages,
        getMsgHub, onIncomingCallRing, acceptIncomingRing, declineIncomingRing, maybeNotify, ensureMsgHub,
        appendChannelMessage, myUserId, renderMessageReactions, toggleReaction, closeEmojiPicker, openEmojiPicker,
        loadChannelMessages, sendMessage,
        loadServers, renderServerRail, selectServer, loadServerMembers,
        loadMyPermissions, canManageRoles, canAssignRoles, canKickMembers, canBanMembers,
        openRolesModal, closeRolesModal, switchRolesModalTab, loadRolesList, renderRoleList, selectRole,
        renderRoleEditor, saveRole, deleteRole, createRole, renderRolesModalMembers, toggleMemberRolesEditor,
        kickMember, banMember, makeOwner, renderBansList, renderServerMembers,
        fileToIconDataUrl, openCreateServerModal, closeCreateServerModal, submitCreateServer,
        toggleInviteFriends, loadReceivedInvites, acceptServerInvite, declineServerInvite,
        loadChannels, renderChannels, selectTextChannel,
        openCreateChannelModal, closeCreateChannelModal, submitCreateChannel, channelSendStopTyping,
        toggleServerMenu, closeServerMenu, openEditServerModal, closeEditServerModal, submitEditServer,
        deleteCurrentChannel, resetServerView, showServerView, leaveServer, deleteServer,
        positionContextMenu, closeContextMenus, showServerContextMenu, showChannelContextMenu,
        deleteContextChannel, openRenameChannelModal, closeRenameChannelModal, submitRenameChannel,
        safeNavigate, setPresence, resetIdleTimer, onActivity,
        updateChannelTypingIndicator, channelClearTypingUser, channelMarkTyping,
        channelTypingUsers, renderedMsgIds,
        setMyServers: (arr) => { myServers = arr; },
        getMyServers: () => myServers,
        getActiveServerId: () => activeServerId,
        getActiveServer: () => activeServer,
        getIsOwner: () => isOwner,
        getMyPermissions: () => myPermissions,
        getActiveChannelId: () => activeChannelId,
        getServerMembers: () => serverMembers,
        getReactionsByMessage: () => reactionsByMessage,
        getIncomingRing: () => incomingRing,
        getRolesModalRoles: () => rolesModalRoles,
        setRolesModalRoles: (arr) => { rolesModalRoles = arr; },
        getRolesModalSelectedRoleId: () => rolesModalSelectedRoleId,
        getManualHold: () => manualHold,
        getContextChannelId: () => contextChannelId,
        getContextChannelName: () => contextChannelName,
        getPendingChannelType: () => pendingChannelType,
        getInitPromise: () => __initPromise,
    };
}
