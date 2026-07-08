// SignalR hub lives next to the API (strip the trailing "/api").
const HUB_URL = API_BASE_URL.replace(/\/api$/, "") + "/hubs/chat";

const renderedIds = new Set(); // message ids currently on screen (reset on conversation switch)
let reactionsByMessage = {};   // messageId -> [{ id, messageId, userId, username, emoji }]
const DM_PAGE_SIZE = 20; // messages loaded initially, and per "load more" page while scrolling up
let hasMoreOlderDmMessages = true;
let isLoadingOlderDmMessages = false;
let friends = [];
let conversations = [];        // every DM conversation (1:1 + groups) the user takes part in
let activeConversation = null; // the DirectConversationDto currently open, or null
let activeFriendId = null;     // set for 1:1 conversations only; null while a group is open
let activeConversationId = null;
let hubConnection = null;
let attachmentStaging = null; // files picked/dropped, staged until send is actually hit

const dmTypingIndicatorEl = document.getElementById("dm-typing-indicator");
const dmTypingUsers = new Map(); // userId -> { username, timer }
let dmTypingOutTimer = null;    // debounce for outgoing StartTypingDm

function updateDmTypingIndicator() {
    const names = [...dmTypingUsers.values()].map((u) => u.username);
    if (!names.length) { dmTypingIndicatorEl.style.display = "none"; return; }
    const label = names.length === 1
        ? `<span>${t("chat.typingOne", { name: escapeHtml(names[0]) })}</span>`
        : `<span>${t("chat.typingMany", { names: names.map(escapeHtml).join(", ") })}</span>`;
    dmTypingIndicatorEl.innerHTML = `${label}<div class="typing-dots"><span></span><span></span><span></span></div>`;
    dmTypingIndicatorEl.style.display = "flex";
}

function dmClearTypingUser(userId) {
    const entry = dmTypingUsers.get(userId);
    if (entry) { clearTimeout(entry.timer); dmTypingUsers.delete(userId); }
    updateDmTypingIndicator();
}

function dmMarkTyping(userId, username) {
    const prev = dmTypingUsers.get(userId);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => dmClearTypingUser(userId), 6000);
    dmTypingUsers.set(userId, { username, timer });
    updateDmTypingIndicator();
}

// ── Voice-call state (1:1 or group — a mesh of one peer looks just like a 1:1 call) ──
const callPeers = {};            // userId -> active RTCPeerConnection
const remoteCallAudios = {};      // userId -> <audio> element playing that participant's voice
let callLocalStream = null;      // our microphone stream
let callConversationId = null;   // conversation the active/ringing call belongs to
let callPendingRings = new Set(); // userIds we've rung who haven't joined or declined yet
let pendingRing = null;          // { conversationId, fromUserId } — an incoming ring awaiting accept/decline
let callIceServers = [{ urls: "stun:stun.l.google.com:19302" }];

const serverListEl = document.getElementById("server-list");
const chatTitleEl = document.getElementById("dm-chat-title");
const chatSubtitleEl = document.getElementById("dm-chat-subtitle");
const messagesEl = document.getElementById("dm-chat-messages");
const chatInputEl = document.getElementById("dm-chat-input");
const sendBtn = document.getElementById("dm-send-btn");

function initials(name) {
    return (name || "?").slice(0, 1).toUpperCase();
}

function t(key, vars) {
    return window.ChronixI18n ? ChronixI18n.t(key, vars) : key;
}

// Render user-supplied text as plain text, never HTML, to avoid breaking the
// layout (or injecting markup) when a message contains "<", "&" etc.
// Replaces a container's content with a centered loading label, or an error
// label plus a Retry button (when onRetry is given) — used for the initial
// page of conversation messages, where a bare empty container would look
// like the app just froze.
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

function escapeHtml(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "";
    return div.innerHTML;
}

// Caches user avatars so DMs can show profile pictures.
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

// Live presence updates pushed from the hub.
function updatePresenceDots(userId, status) {
    const st = statusInfo(status);
    document.querySelectorAll(`[data-user-id="${userId}"]`).forEach((row) => {
        const sub = row.querySelector(".sub");
        if (sub) sub.innerHTML = `<span class="status-dot ${st.cls}"></span> ${st.label}`;
    });
}

function onPresenceChanged(userId, status) {
    updatePresenceDots(userId, status);
    if (userId === activeFriendId) chatSubtitleEl.textContent = statusInfo(status).label;
    const me = currentUser();
    if (me && me.id === userId) {
        localStorage.setItem("chronix_user", JSON.stringify({ ...me, status }));
        dmApplyOwnStatus(status);
    }
}

// Reflects the current user's own status text/colour in the top bar.
function dmApplyOwnStatus(status) {
    const st = statusInfo(status);
    const topbar = document.querySelector(".profile-status");
    if (topbar) { topbar.className = `profile-status ${st.cls}`; topbar.textContent = st.label; }
}

function formatTime(iso) {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function currentUser() {
    return JSON.parse(localStorage.getItem("chronix_user") || "null");
}

function renderCurrentUser() {
    const user = currentUser();
    if (!user) return;

    const displayName = user.displayName || user.username;
    avatarCache[user.id] = user.avatarUrl || null;
    document.querySelectorAll(".profile .avatar").forEach((el) => {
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
    if (profileNameEl) profileNameEl.innerHTML = `${escapeHtml(displayName)} <span class="caret">▾</span>`;

    dmApplyOwnStatus(user.status);
}

async function renderServerBar() {
    serverListEl.innerHTML = "";
    let servers = [];
    try {
        servers = await api.get("/servers/mine");
    } catch (err) {
        serverListEl.innerHTML = `<div class="dm-item">Error loading servers</div>`;
        return;
    }
    servers.forEach((s) => {
        const el = document.createElement("div");
        el.className = "dm-item";
        el.title = s.name;

        const avatarEl = document.createElement("div");
        avatarEl.className = "avatar";
        if (s.iconUrl) {
            avatarEl.style.backgroundImage = `url("${s.iconUrl}")`;
            avatarEl.style.backgroundSize = "cover";
            avatarEl.style.backgroundPosition = "center";
        } else {
            avatarEl.dataset.color = "1";
            avatarEl.textContent = initials(s.name);
        }

        const infoEl = document.createElement("div");
        infoEl.className = "dm-info";
        infoEl.innerHTML = `<div class="name">${escapeHtml(s.name)}</div>`;

        el.appendChild(avatarEl);
        el.appendChild(infoEl);
        // Open the server view focused on this server.
        el.addEventListener("click", () => dmSafeNavigate(`../../index.html?serverId=${s.id}`));
        serverListEl.appendChild(el);
    });
}

// Display name for a conversation: the group's name (or member list, if unnamed)
// for groups, or the other participant's name for a 1:1.
function conversationDisplayName(c) {
    if (c.isGroup) {
        if (c.groupName) return c.groupName;
        const me = myUserId();
        return c.members.filter((m) => m.id !== me).map((m) => m.displayName || m.username).join(", ") || t("dm.groupFallback");
    }
    const me = myUserId();
    const other = c.members.find((m) => m.id !== me) || c.members[0];
    return other ? (other.displayName || other.username) : "Direct Messages";
}

const dmRailItemsEl = document.getElementById("dm-rail-items");

function renderDmRail() {
    dmRailItemsEl.innerHTML = "";

    friends.forEach((f) => {
        const name = f.friend.displayName || f.friend.username;
        const el = document.createElement("div");
        el.className = "avatar" + (f.friend.id === activeFriendId ? " active" : "");
        el.dataset.color = "1";
        el.title = name;
        if (f.friend.avatarUrl) {
            el.style.backgroundImage = `url("${f.friend.avatarUrl}")`;
            el.style.backgroundSize = "cover";
            el.style.backgroundPosition = "center";
        } else {
            el.textContent = initials(name);
        }
        el.addEventListener("click", () => selectFriend(f.friend.id));
        dmRailItemsEl.appendChild(el);
    });

    conversations.filter((c) => c.isGroup).forEach((c) => {
        const name = conversationDisplayName(c);
        const el = document.createElement("div");
        el.className = "avatar" + (!activeFriendId && c.id === activeConversationId ? " active" : "");
        el.dataset.color = "3";
        el.title = name;
        if (c.iconUrl) {
            el.style.backgroundImage = `url("${c.iconUrl}")`;
            el.style.backgroundSize = "cover";
            el.style.backgroundPosition = "center";
        } else {
            el.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>`;
        }
        el.addEventListener("click", () => selectConversation(c.id));
        el.addEventListener("contextmenu", (e) => showDmRailContextMenu(e, c.id));
        dmRailItemsEl.appendChild(el);
    });
}

// ── Right-click menu on a group avatar in the rail ───────────────────────────
let dmRailContextConversationId = null;

function showDmRailContextMenu(e, conversationId) {
    e.preventDefault();
    dmRailContextConversationId = conversationId;
    const menu = document.getElementById("dm-rail-context-menu");
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;
    menu.style.display = "block";
}

function closeDmRailContextMenu() {
    document.getElementById("dm-rail-context-menu").style.display = "none";
}

document.addEventListener("click", closeDmRailContextMenu);

document.getElementById("dm-rail-ctx-leave-group").addEventListener("click", () => {
    closeDmRailContextMenu();
    if (dmRailContextConversationId) leaveGroup(dmRailContextConversationId);
});

document.getElementById("dm-rail-ctx-change-picture").addEventListener("click", () => {
    closeDmRailContextMenu();
    if (dmRailContextConversationId) document.getElementById("dm-rail-icon-file").click();
});

document.getElementById("dm-rail-icon-file").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    const conversationId = dmRailContextConversationId;
    e.target.value = "";
    if (!file || !conversationId) return;
    try {
        const iconUrl = await fileToIconDataUrl(file);
        const updated = await api.put(`/dm/conversations/${conversationId}`, { iconUrl });
        const idx = conversations.findIndex((c) => c.id === updated.id);
        if (idx >= 0) conversations[idx] = updated;
        if (activeConversationId === updated.id) activeConversation = updated;
        renderDmRail();
    } catch (err) {
        alert(t("error.couldNotUpdateGroup", { message: err.message }));
    }
});

// ── Message rendering ──────────────────────────────────────────────────────

// Builds a message row without inserting it anywhere, so callers can either
// append (new/live messages) or insert it at a specific position (older
// history paged in above what's currently shown).
function buildMessageEl(msg) {
    const me = currentUser();
    const mine = me && msg.authorId === me.id;

    const el = document.createElement("div");
    el.className = "message";
    el.dataset.messageId = msg.id;
    el.innerHTML = `
        <div class="avatar" data-color="${mine ? 1 : 2}"></div>
        <div class="message-content">
            <div class="message-header">
                <span class="author">${escapeHtml(msg.authorName)}</span>
                <span class="time">${formatTime(msg.createdAt)}${msg.isEdited ? " (edited)" : ""}</span>
            </div>
            <div class="text">${escapeHtml(msg.content)}</div>
            <div class="attachments"></div>
            <div class="reactions"></div>
        </div>
    `;
    if (window.ChronixCompose) ChronixCompose.renderAttachments(el.querySelector(".attachments"), msg.attachments);
    applyAvatar(el.querySelector(".avatar"), msg.authorId, msg.authorName);
    return el;
}

function appendMessage(msg) {
    // Both the POST response and the realtime echo carry the same message, so
    // dedupe by id to render each message exactly once.
    if (renderedIds.has(msg.id)) return;
    renderedIds.add(msg.id);
    const el = buildMessageEl(msg);
    messagesEl.appendChild(el);
    renderMessageReactions(msg.id);
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

// Pages in the next-older chunk of conversation history once the user scrolls
// near the top of what's currently loaded. Keeps the scroll position steady
// by measuring the content height before/after prepending the older rows.
async function loadOlderDmMessages() {
    if (isLoadingOlderDmMessages || !hasMoreOlderDmMessages || !activeConversationId) return;
    const oldestEl = messagesEl.querySelector(".message");
    if (!oldestEl) return;

    isLoadingOlderDmMessages = true;
    const indicator = document.createElement("div");
    indicator.style.cssText = "text-align:center; padding:8px; font-size:12px; color:var(--text-secondary);";
    indicator.textContent = t("common.loading");
    messagesEl.insertBefore(indicator, oldestEl);
    const prevScrollHeight = messagesEl.scrollHeight;
    const prevScrollTop = messagesEl.scrollTop;

    try {
        const older = await api.get(`/dm/conversations/${activeConversationId}/messages?before=${oldestEl.dataset.messageId}&limit=${DM_PAGE_SIZE}`);
        hasMoreOlderDmMessages = older.length === DM_PAGE_SIZE;
        // older comes back newest-first; reverse so the oldest lands at the
        // very top, inserting each one just before the (still in place) indicator.
        older.slice().reverse().forEach((msg) => {
            if (renderedIds.has(msg.id)) return;
            renderedIds.add(msg.id);
            const el = buildMessageEl(msg);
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
        indicator.addEventListener("click", () => { indicator.remove(); loadOlderDmMessages(); }, { once: true });
        messagesEl.scrollTop = prevScrollTop + (messagesEl.scrollHeight - prevScrollHeight);
    }
    isLoadingOlderDmMessages = false;
}

messagesEl.addEventListener("scroll", () => {
    if (messagesEl.scrollTop < 150) loadOlderDmMessages();
});

// ── Reactions ────────────────────────────────────────────────────────────────
const REACTION_EMOJIS = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"];
let emojiPickerEl = null;

function myUserId() {
    const me = currentUser();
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
            await api.delete(`/dm/messages/${messageId}/reactions?emoji=${encodeURIComponent(emoji)}`);
        } else {
            await api.post(`/dm/messages/${messageId}/reactions`, { emoji });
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

    const r = e.target.getBoundingClientRect();
    const pw = emojiPickerEl.offsetWidth || 240;
    emojiPickerEl.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pw - 8))}px`;
    emojiPickerEl.style.top = `${Math.max(8, r.top - emojiPickerEl.offsetHeight - 6)}px`;
}

document.addEventListener("click", (e) => {
    if (emojiPickerEl && !emojiPickerEl.contains(e.target)) closeEmojiPicker();
});

function updateMessage(msg) {
    const row = messagesEl.querySelector(`[data-message-id="${msg.id}"]`);
    if (!row) return;
    row.querySelector(".text").textContent = msg.content;
    const time = row.querySelector(".time");
    if (time) time.textContent = `${formatTime(msg.createdAt)} (edited)`;
}

function removeMessage(id) {
    const row = messagesEl.querySelector(`[data-message-id="${id}"]`);
    if (row) row.remove();
    renderedIds.delete(id);
}

// ── Realtime (SignalR) ─────────────────────────────────────────────────────

function getHubConnection() {
    if (hubConnection) return hubConnection;

    hubConnection = new signalR.HubConnectionBuilder()
        .withUrl(HUB_URL, { accessTokenFactory: () => localStorage.getItem("chronix_token") })
        .withAutomaticReconnect()
        .build();

    // Only update the UI for the conversation that's currently open.
    hubConnection.on("ReceiveDirectMessage", (msg) => {
        if (msg.conversationId === activeConversationId) appendMessage(msg);
    });
    // Per-user push from the backend for every new message, independent of which
    // conversation group we've joined. Drives the top-center toast.
    hubConnection.on("ReceiveNotification", (n) => {
        maybeNotify(n);
        if (!window.ChronixInbox || !n) return;
        let label, onClick;
        if (n.kind === "dm") {
            label = t("notif.directMessage");
            onClick = () => selectFriend(n.authorId);
        } else if (n.kind === "channel") {
            label = t("notif.serverMessage");
            onClick = () => { window.location.href = "../../index.html"; };
        } else {
            label = t("notif.generic");
            onClick = () => {};
        }
        ChronixInbox.addItem({ authorName: n.authorName || t("common.unknown"), label, time: n.createdAt, onClick });
    });
    hubConnection.on("DirectMessageEdited", (msg) => {
        if (msg.conversationId === activeConversationId) updateMessage(msg);
    });
    hubConnection.on("DirectMessageDeleted", ({ id, conversationId }) => {
        if (conversationId === activeConversationId) removeMessage(id);
    });
    // Live reaction updates for the open conversation.
    hubConnection.on("DirectReactionAdded", ({ conversationId, reaction }) => {
        if (conversationId !== activeConversationId || !reaction) return;
        const arr = reactionsByMessage[reaction.messageId] || (reactionsByMessage[reaction.messageId] = []);
        if (!arr.some((r) => r.id === reaction.id)) arr.push(reaction);
        renderMessageReactions(reaction.messageId);
    });
    hubConnection.on("DirectReactionRemoved", ({ conversationId, messageId, userId, emoji }) => {
        if (conversationId !== activeConversationId) return;
        const arr = reactionsByMessage[messageId];
        if (!arr) return;
        reactionsByMessage[messageId] = arr.filter((r) => !(r.userId === userId && r.emoji === emoji));
        renderMessageReactions(messageId);
    });
    hubConnection.on("PresenceChanged", ({ userId, status }) => onPresenceChanged(userId, status));

    // A group we're already in got a new member — refresh the cached conversation
    // (and the header/rail if it's the one currently open).
    hubConnection.on("ConversationMemberAdded", (updated) => {
        const idx = conversations.findIndex((c) => c.id === updated.id);
        if (idx >= 0) conversations[idx] = updated; else conversations.push(updated);
        renderDmRail();
        if (activeConversationId === updated.id) selectConversation(updated.id);
    });
    // A group's name/picture changed (ours or another member's edit) — just
    // refresh the rail + header text, no need to reload message history.
    hubConnection.on("ConversationUpdated", (updated) => {
        const idx = conversations.findIndex((c) => c.id === updated.id);
        if (idx >= 0) conversations[idx] = updated;
        renderDmRail();
        if (activeConversationId === updated.id) {
            activeConversation = updated;
            chatTitleEl.textContent = conversationDisplayName(updated);
        }
    });
    // We were just added to a brand-new (or existing) group conversation.
    hubConnection.on("AddedToConversation", (convo) => {
        if (!conversations.some((c) => c.id === convo.id)) conversations.push(convo);
        renderDmRail();
    });
    hubConnection.on("ConversationMemberRemoved", async ({ conversationId }) => {
        try { conversations = await api.get("/dm/conversations"); } catch (_) { return; }
        renderDmRail();
        if (activeConversationId === conversationId) {
            const stillIn = conversations.find((c) => c.id === conversationId);
            if (stillIn) selectConversation(conversationId);
        }
    });

    hubConnection.on("DmUserTyping", ({ conversationId, userId, username }) => {
        if (conversationId !== activeConversationId) return;
        const me = currentUser();
        if (me && userId === me.id) return;
        dmMarkTyping(userId, username);
    });
    hubConnection.on("DmUserStoppedTyping", ({ conversationId, userId }) => {
        if (conversationId !== activeConversationId) return;
        dmClearTypingUser(userId);
    });

    hubConnection.on("FriendRequestReceived", (n) => {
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

    // ── DM call signaling (1:1 and group) ────────────────────────────────────
    // A ring is a deliberate invite that shows the accept/decline prompt; once
    // accepted (or when starting a call), JoinDmCall triggers the reactive mesh
    // handshake below — the same pattern voice.js uses for server voice channels.
    hubConnection.on("IncomingCallRing", ({ conversationId, fromUserId }) => {
        pendingRing = { conversationId, fromUserId: parseInt(fromUserId, 10) };
        showIncomingCall(pendingRing.fromUserId);
    });
    hubConnection.on("UserJoinedDmCall", async ({ conversationId, userId }) => {
        if (String(conversationId) !== String(callConversationId) || !userId) return;
        callPendingRings.delete(parseInt(userId, 10));
        const pc = createCallPeerFor(userId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await getHubConnection().invoke("SendOffer", String(callConversationId), String(userId), offer);
        showCallBar("In call");
    });
    hubConnection.on("UserLeftDmCall", ({ conversationId, userId }) => {
        if (String(conversationId) !== String(callConversationId)) return;
        handleCallPeerGone(userId);
    });
    hubConnection.on("ReceiveOffer", async ({ channelId, fromUserId, sdpOffer }) => {
        // We only ever get an offer once we've already joined this call's group
        // (either as the caller, or right after accepting a ring) — no prompt needed here.
        if (String(channelId) !== String(callConversationId)) return;
        const pc = createCallPeerFor(fromUserId);
        await pc.setRemoteDescription(sdpOffer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await getHubConnection().invoke("SendAnswer", String(channelId), String(fromUserId), answer);
        showCallBar("In call");
    });
    hubConnection.on("ReceiveAnswer", async ({ fromUserId, sdpAnswer }) => {
        const pc = callPeers[parseInt(fromUserId, 10)];
        if (pc) { try { await pc.setRemoteDescription(sdpAnswer); } catch (_) {} }
    });
    hubConnection.on("ReceiveIceCandidate", async ({ fromUserId, candidate }) => {
        if (!candidate) return;
        const pc = callPeers[parseInt(fromUserId, 10)];
        if (pc) { try { await pc.addIceCandidate(candidate); } catch (_) {} }
    });
    // A specific person declined our ring, or an already-connected peer hung up.
    hubConnection.on("CallEnded", ({ fromUserId }) => {
        if (pendingRing && String(pendingRing.fromUserId) === String(fromUserId)) {
            pendingRing = null;
            hideIncomingCall();
            return;
        }
        handleCallPeerGone(fromUserId);
    });
    // Our call was escalated into a group — leave the old call group, join the new one.
    hubConnection.on("CallRelocated", ({ oldConversationId, newConversationId }) => {
        if (String(callConversationId) !== String(oldConversationId)) return;
        relocateActiveCall(parseInt(newConversationId, 10));
    });

    return hubConnection;
}

// Pop a top-center toast for an incoming message, unless it's our own or it's
// the DM conversation we're already viewing with the window focused.
function maybeNotify(n) {
    if (!window.chronixNotify || !n) return;
    const me = currentUser();
    if (me && n.authorId === me.id) return;
    if (n.kind === "dm" && n.conversationId === activeConversationId && document.hasFocus()) return;

    getAvatarUrl(n.authorId).then((url) => {
        window.chronixNotify({
            title: n.authorName,
            text: n.content,
            avatarName: n.authorName,
            avatarUrl: url || null,
            onClick: () => {
                if (n.kind === "dm") {
                    selectFriend(n.authorId);
                } else {
                    dmSafeNavigate("../../index.html");
                }
            },
        });
    });
}

let _hubStartPromise = null;
async function ensureHubStarted() {
    const conn = getHubConnection();
    if (conn.state !== signalR.HubConnectionState.Disconnected) return conn;
    if (!_hubStartPromise) _hubStartPromise = conn.start().finally(() => { _hubStartPromise = null; });
    await _hubStartPromise;
    return conn;
}

// ── Conversation handling ──────────────────────────────────────────────────

// Opens a 1:1 with a friend (creating the conversation if needed), then hands
// off to selectConversation for the actual loading/rendering.
async function selectFriend(friendId) {
    const friend = friends.find((f) => f.friend.id === friendId);
    if (!friend) return;

    // Paint instantly from the friends list so the header isn't blank while we wait on the network.
    activeFriendId = friendId;
    activeConversation = null;
    chatTitleEl.textContent = friend.friend.displayName || friend.friend.username;
    chatSubtitleEl.textContent = statusInfo(friend.friend.status).label;
    renderDmRail();

    renderChatStatus(messagesEl, { text: t("common.loading") });
    try {
        const convo = await api.post("/dm/conversations", { recipientUserId: friendId, isGroup: false });
        if (!conversations.some((c) => c.id === convo.id)) conversations.push(convo);
        await selectConversation(convo.id);
    } catch (err) {
        chatSubtitleEl.textContent = t("dm.loadFailed", { message: err.message });
        renderChatStatus(messagesEl, { text: t("dm.loadFailed", { message: err.message }), isError: true, onRetry: () => selectFriend(friendId) });
    }
}

// Opens any conversation already in the local `conversations` cache — 1:1 or group.
async function selectConversation(conversationId) {
    const convo = conversations.find((c) => c.id === conversationId);
    if (!convo) return;

    const me = myUserId();
    activeConversation = convo;
    activeFriendId = convo.isGroup ? null : (convo.members.find((m) => m.id !== me)?.id ?? null);

    chatTitleEl.textContent = conversationDisplayName(convo);
    chatSubtitleEl.textContent = convo.isGroup
        ? t("dm.memberCount", { count: convo.members.length })
        : statusInfo((convo.members.find((m) => m.id === activeFriendId) || {}).status).label;
    document.getElementById("dm-add-member-btn").style.display = convo.isGroup ? "inline-flex" : "none";
    document.getElementById("dm-remove-friend-btn").style.display = convo.isGroup ? "none" : "block";
    document.getElementById("dm-block-friend-btn").style.display = convo.isGroup ? "none" : "block";
    document.getElementById("dm-leave-group-btn").style.display = convo.isGroup ? "block" : "none";
    renderDmRail();

    messagesEl.innerHTML = "";
    renderedIds.clear();
    reactionsByMessage = {};
    hasMoreOlderDmMessages = true;
    isLoadingOlderDmMessages = false;
    closeEmojiPicker();
    dmTypingUsers.forEach((e) => clearTimeout(e.timer));
    dmTypingUsers.clear();
    updateDmTypingIndicator();

    renderChatStatus(messagesEl, { text: t("common.loading") });
    try {
        const conn = await ensureHubStarted();
        // Leave the previously open conversation group, join the new one.
        const previousConversationId = activeConversationId;
        if (previousConversationId && previousConversationId !== conversationId) {
            try { await conn.invoke("LeaveConversation", String(previousConversationId)); } catch (_) {}
        }
        activeConversationId = conversationId;
        await conn.invoke("JoinConversation", String(conversationId));

        // Only load the latest page; older history pages in on demand as the
        // user scrolls up (see loadOlderDmMessages). History comes back
        // newest-first; reverse so the oldest is at the top.
        const history = await api.get(`/dm/conversations/${conversationId}/messages?limit=${DM_PAGE_SIZE}`);
        hasMoreOlderDmMessages = history.length === DM_PAGE_SIZE;
        messagesEl.innerHTML = "";
        history.reverse().forEach(appendMessage);

        try {
            const reactions = await api.get(`/dm/conversations/${conversationId}/reactions`);
            reactions.forEach((r) => {
                (reactionsByMessage[r.messageId] = reactionsByMessage[r.messageId] || []).push(r);
            });
            Object.keys(reactionsByMessage).forEach((mid) => renderMessageReactions(mid));
        } catch (_) { /* no reactions / ignore */ }
    } catch (err) {
        chatSubtitleEl.textContent = t("dm.loadFailed", { message: err.message });
        renderChatStatus(messagesEl, { text: t("dm.loadFailed", { message: err.message }), isError: true, onRetry: () => selectConversation(conversationId) });
    }
}

// ── DM header options menu (remove/block a friend, or leave the open group) ─

function toggleDmOptionsMenu() {
    if (!activeConversationId) return;
    const menu = document.getElementById("dm-options-menu");
    menu.style.display = menu.style.display === "block" ? "none" : "block";
}

function closeDmOptionsMenu() {
    const menu = document.getElementById("dm-options-menu");
    if (menu) menu.style.display = "none";
}

async function afterFriendRemovedOrBlocked() {
    activeFriendId = null;
    activeConversation = null;
    activeConversationId = null;
    chatTitleEl.textContent = "Direct Messages";
    chatSubtitleEl.textContent = "Select a friend to start chatting.";
    messagesEl.innerHTML = "";
    renderedIds.clear();
    friends = await api.get("/friendships");
    renderDmRail();
    // Keep the Friends panel (index.html/friends.js) in sync if it's currently open.
    if (typeof loadFriends === "function") loadFriends();
}

async function removeCurrentDmFriend() {
    closeDmOptionsMenu();
    const friend = friends.find((f) => f.friend.id === activeFriendId);
    if (!friend) return;
    const name = friend.friend.displayName || friend.friend.username;
    if (!confirm(t("confirm.removeFriend", { name }))) return;
    try {
        await api.delete(`/friendships/${friend.id}`);
        await afterFriendRemovedOrBlocked();
    } catch (err) {
        alert(t("error.couldNotRemoveFriend", { message: err.message }));
    }
}

async function blockCurrentDmFriend() {
    closeDmOptionsMenu();
    const friend = friends.find((f) => f.friend.id === activeFriendId);
    if (!friend) return;
    const name = friend.friend.displayName || friend.friend.username;
    if (!confirm(t("confirm.blockFriend", { name }))) return;
    try {
        await api.patch(`/friendships/${friend.id}/block`);
        await afterFriendRemovedOrBlocked();
    } catch (err) {
        alert(t("error.couldNotBlockUser", { message: err.message }));
    }
}

// Leaves a group — it just disappears from your own DM rail; everyone else
// keeps the conversation as it was. `conversationId` doesn't have to be the
// currently open conversation (e.g. right-clicking a group in the rail).
async function leaveGroup(conversationId) {
    const convo = conversations.find((c) => c.id === conversationId);
    if (!convo || !convo.isGroup) return;
    const name = conversationDisplayName(convo);
    if (!confirm(t("confirm.leaveGroup", { name }))) return;

    if (callConversationId === conversationId) endCall();

    try {
        await api.delete(`/dm/conversations/${conversationId}/members/${myUserId()}`);
    } catch (err) {
        alert(t("error.couldNotLeaveGroup", { message: err.message }));
        return;
    }

    conversations = conversations.filter((c) => c.id !== conversationId);
    try { await getHubConnection().invoke("LeaveConversation", String(conversationId)); } catch (_) {}

    if (activeConversationId === conversationId) {
        activeConversation = null;
        activeConversationId = null;
        activeFriendId = null;
        chatTitleEl.textContent = t("dm.title");
        chatSubtitleEl.textContent = t("dm.selectFriendHint");
        messagesEl.innerHTML = "";
        renderedIds.clear();
        document.getElementById("dm-add-member-btn").style.display = "none";
        document.getElementById("dm-leave-group-btn").style.display = "none";
    }
    renderDmRail();
}

// Leaves the currently open group (from the dm-options-menu ⋯ button).
async function leaveCurrentGroup() {
    closeDmOptionsMenu();
    if (!activeConversation || !activeConversation.isGroup) return;
    await leaveGroup(activeConversation.id);
}

document.getElementById("dm-options-btn").addEventListener("click", toggleDmOptionsMenu);
document.getElementById("dm-remove-friend-btn").addEventListener("click", removeCurrentDmFriend);
document.getElementById("dm-block-friend-btn").addEventListener("click", blockCurrentDmFriend);
document.getElementById("dm-leave-group-btn").addEventListener("click", leaveCurrentGroup);
document.addEventListener("click", (e) => {
    const menu = document.getElementById("dm-options-menu");
    const btn = document.getElementById("dm-options-btn");
    if (menu && menu.style.display === "block" && !menu.contains(e.target) && !btn.contains(e.target)) {
        menu.style.display = "none";
    }
});

async function sendMessage() {
    if (!activeConversationId) return;
    const text = chatInputEl.value.trim();
    const attachments = attachmentStaging ? attachmentStaging.list() : [];
    if (!text && !attachments.length) return;

    chatInputEl.value = "";
    clearTimeout(dmTypingOutTimer);
    dmSendStopTyping();
    try {
        const msg = await api.post(`/dm/conversations/${activeConversationId}/messages`, { content: text, attachments });
        appendMessage(msg); // realtime echo for the same id is deduped
        if (attachmentStaging) attachmentStaging.clear();
    } catch (err) {
        chatSubtitleEl.textContent = `Could not send: ${err.message}`;
        if (text) chatInputEl.value = text; // restore so the user doesn't lose their text
    }
}

// ── Voice calls ─────────────────────────────────────────────────────────────

async function refreshCallIceServers() {
    try {
        const creds = await api.get("/voice/turn-credentials");
        callIceServers = [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: creds.urls, username: creds.username, credential: creds.password },
        ];
    } catch (_) {
        // Fall back to STUN only — works on most home networks.
    }
}

// Creates (or returns the existing) peer connection for one call participant.
// A 1:1 call is just a mesh of one — the same code path handles both.
function createCallPeerFor(userId) {
    const id = parseInt(userId, 10);
    if (callPeers[id]) return callPeers[id];

    const pc = new RTCPeerConnection({ iceServers: callIceServers });
    callPeers[id] = pc;

    if (callLocalStream) {
        callLocalStream.getTracks().forEach((t) => pc.addTrack(t, callLocalStream));
    }

    pc.onicecandidate = (e) => {
        if (e.candidate) {
            getHubConnection()
                .invoke("SendIceCandidate", String(callConversationId), String(id), e.candidate)
                .catch(() => {});
        }
    };

    pc.ontrack = (e) => {
        let audioEl = remoteCallAudios[id];
        if (!audioEl) {
            audioEl = document.createElement("audio");
            audioEl.autoplay = true;
            document.body.appendChild(audioEl);
            remoteCallAudios[id] = audioEl;
        }
        audioEl.srcObject = e.streams[0];
    };

    // If the connection drops (other side hung up, network died), just drop that one peer.
    pc.onconnectionstatechange = () => {
        if (["failed", "disconnected", "closed"].includes(pc.connectionState)) handleCallPeerGone(id);
    };

    return pc;
}

function closeCallPeer(userId) {
    const id = parseInt(userId, 10);
    const pc = callPeers[id];
    if (pc) { pc.close(); delete callPeers[id]; }
    const audioEl = remoteCallAudios[id];
    if (audioEl) { audioEl.srcObject = null; audioEl.remove(); delete remoteCallAudios[id]; }
}

// One participant left (declined, hung up, disconnected). If nobody is left
// connected or still ringing, the call is over for us too.
function handleCallPeerGone(userId) {
    const id = parseInt(userId, 10);
    closeCallPeer(id);
    callPendingRings.delete(id);
    if (Object.keys(callPeers).length === 0 && callPendingRings.size === 0) {
        endCall(false);
    } else {
        showCallBar("In call");
    }
}

// Starts a call for the currently open conversation: joins its call group, then
// rings every other member (just the one friend for a 1:1, everyone for a group).
async function startCall() {
    if (callConversationId) return; // already in/placing a call
    if (!activeConversationId || !activeConversation) return;

    const me = myUserId();
    const targets = activeConversation.members.map((m) => m.id).filter((id) => id !== me);
    if (targets.length === 0) return;

    try {
        callLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
        alert(`Could not access your microphone: ${err.message}`);
        return;
    }

    await refreshCallIceServers();
    await ensureHubStarted();

    callConversationId = activeConversationId;
    try {
        await getHubConnection().invoke("JoinDmCall", String(callConversationId));
        for (const id of targets) {
            callPendingRings.add(id);
            await getHubConnection().invoke("RingForCall", String(id), String(callConversationId));
        }
    } catch (err) {
        callConversationId = null;
        callPendingRings.clear();
        alert(t("error.couldNotStartCall", { message: err.message }));
        return;
    }

    showCallBar("Calling…");
}

async function acceptCall() {
    if (!pendingRing) return;
    const { conversationId, fromUserId } = pendingRing;
    pendingRing = null;
    hideIncomingCall();
    // The server-view page (main frame) has its own hub connection and may be
    // ringing independently on the same event — tell it to stand down too.
    window.parent.postMessage({ type: "call-ring-resolved", fromUserId }, "*");

    try {
        callLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
        alert(`Could not access your microphone: ${err.message}`);
        signalEndCall(conversationId, fromUserId);
        return;
    }

    await refreshCallIceServers();
    callConversationId = conversationId;
    await getHubConnection().invoke("JoinDmCall", String(conversationId));
    showCallBar("In call");
}

// Notify a specific person that we declined/hung up so their "Calling…" UI clears.
function signalEndCall(conversationId, targetUserId) {
    if (conversationId == null || targetUserId == null) return;
    getHubConnection().invoke("EndCall", String(conversationId), String(targetUserId)).catch(() => {});
}

function declineCall() {
    if (pendingRing) {
        signalEndCall(pendingRing.conversationId, pendingRing.fromUserId);
        // The server-view page (main frame) has its own hub connection and may be
        // ringing independently on the same event — tell it to stand down too.
        window.parent.postMessage({ type: "call-ring-resolved", fromUserId: pendingRing.fromUserId }, "*");
    }
    pendingRing = null;
    hideIncomingCall();
}

// notify=false when we're tearing down because everyone else already left/declined.
function endCall(notify = true) {
    if (notify && callConversationId) {
        const targets = new Set([...Object.keys(callPeers).map(Number), ...callPendingRings]);
        targets.forEach((uid) => signalEndCall(callConversationId, uid));
    }
    if (callConversationId) {
        getHubConnection().invoke("LeaveDmCall", String(callConversationId)).catch(() => {});
    }
    Object.keys(callPeers).forEach(closeCallPeer);
    callPendingRings.clear();
    if (callLocalStream) { callLocalStream.getTracks().forEach((t) => t.stop()); callLocalStream = null; }
    callConversationId = null;
    hideCallBar();
}

// The call was escalated into a new group conversation — leave the old call
// group and rejoin under the new id (mesh reconnects reactively from there).
async function relocateActiveCall(newConversationId) {
    Object.keys(callPeers).forEach(closeCallPeer);
    if (callConversationId) {
        try { await getHubConnection().invoke("LeaveDmCall", String(callConversationId)); } catch (_) {}
    }
    callConversationId = newConversationId;
    callPendingRings.clear();

    if (!conversations.some((c) => c.id === newConversationId)) {
        try { conversations = await api.get("/dm/conversations"); } catch (_) {}
    }
    if (conversations.some((c) => c.id === newConversationId)) {
        await selectConversation(newConversationId);
    }

    await getHubConnection().invoke("JoinDmCall", String(newConversationId));
    showCallBar("In call");
}

// Invites one more friend into the active call. If the call already belongs to
// a group conversation, they're just added and rung. If it's still a 1:1, a new
// group conversation is created with everyone currently in the call, and every
// participant (including us) relocates their call to it.
async function inviteFriendToCall(newFriendId) {
    if (!callConversationId) return;
    const convo = conversations.find((c) => c.id === callConversationId);

    if (convo && convo.isGroup) {
        try {
            const updated = await api.post(`/dm/conversations/${callConversationId}/members`, { userId: newFriendId });
            const idx = conversations.findIndex((c) => c.id === updated.id);
            if (idx >= 0) conversations[idx] = updated; else conversations.push(updated);
            if (activeConversationId === updated.id) activeConversation = updated;
        } catch (err) {
            alert(t("error.couldNotAddFriend", { message: err.message }));
            return;
        }
        callPendingRings.add(newFriendId);
        await getHubConnection().invoke("RingForCall", String(newFriendId), String(callConversationId));
        showCallBar("In call");
        return;
    }

    const currentIds = [...new Set([...Object.keys(callPeers).map(Number), ...callPendingRings])];
    const memberIds = [...new Set([...currentIds, newFriendId])];

    let group;
    try {
        group = await api.post("/dm/conversations", { isGroup: true, memberIds, groupName: null });
    } catch (err) {
        alert(t("error.couldNotCreateGroup", { message: err.message }));
        return;
    }
    conversations.push(group);

    const oldConversationId = callConversationId;
    for (const id of currentIds) {
        try { await getHubConnection().invoke("RelocateCall", String(id), String(oldConversationId), String(group.id)); } catch (_) {}
    }

    Object.keys(callPeers).forEach(closeCallPeer);
    try { await getHubConnection().invoke("LeaveDmCall", String(oldConversationId)); } catch (_) {}
    callConversationId = group.id;
    callPendingRings.clear();

    await selectConversation(group.id);
    await getHubConnection().invoke("JoinDmCall", String(group.id));

    callPendingRings.add(newFriendId);
    await getHubConnection().invoke("RingForCall", String(newFriendId), String(group.id));

    showCallBar("In call");
}

function friendName(userId) {
    const id = parseInt(userId, 10);
    const f = friends.find((x) => x.friend.id === id);
    if (f) return f.friend.displayName || f.friend.username;
    const m = conversations.flatMap((c) => c.members).find((u) => u.id === id);
    return m ? (m.displayName || m.username) : `User ${id}`;
}

function showCallBar(status) {
    document.getElementById("dm-call-status").textContent = status;
    document.getElementById("dm-call-bar").style.display = "flex";
    document.getElementById("dm-call-invite-btn").style.display = "inline-flex";
    const names = [...new Set([...Object.keys(callPeers).map(Number), ...callPendingRings])].map(friendName);
    window.parent.postMessage({ type: 'dm-call-active', partnerName: names.join(", ") }, '*');
}
function hideCallBar() {
    document.getElementById("dm-call-bar").style.display = "none";
    document.getElementById("dm-call-invite-btn").style.display = "none";
    window.parent.postMessage({ type: 'dm-call-ended' }, '*');
}
function showIncomingCall(fromUserId) {
    const name = friendName(fromUserId);
    if (window.ChronixCallUI) {
        getAvatarUrl(fromUserId).then((url) => {
            window.ChronixCallUI.showIncoming({
                name,
                avatarUrl: url || null,
                onAccept: acceptCall,
                onDecline: declineCall,
            });
        });
        return;
    }
    // Fallback to the old inline banner if the module didn't load.
    document.getElementById("dm-incoming-text").textContent = `Incoming call from ${name}`;
    document.getElementById("dm-incoming-call").style.display = "flex";
}
function hideIncomingCall() {
    if (window.ChronixCallUI) window.ChronixCallUI.hideIncoming();
    const banner = document.getElementById("dm-incoming-call");
    if (banner) banner.style.display = "none";
}

// The server-view page resolved a ring we're also independently ringing for
// (both frames keep their own hub connection) — stop our own card/tone too.
window.addEventListener("message", ({ data }) => {
    if (!data || data.type !== "call-ring-resolved") return;
    if (!pendingRing || String(pendingRing.fromUserId) !== String(data.fromUserId)) return;
    pendingRing = null;
    hideIncomingCall();
});

async function init() {
    renderCurrentUser();
    renderServerBar();

    try {
        friends = await api.get("/friendships");
        conversations = await api.get("/dm/conversations");
    } catch (err) {
        chatSubtitleEl.textContent = `Error loading friends: ${err.message}`;
        return;
    }

    // Start the realtime connection up front so messages arrive even before the
    // first conversation is opened.
    try { await ensureHubStarted(); } catch (_) {}

    // A call accepted from the server view is forwarded here — pick it up and
    // connect it, so the user lands directly in the call.
    const forwarded = await consumeForwardedCall();

    if (!friends.length && !conversations.some((c) => c.isGroup)) {
        chatTitleEl.textContent = "No friends yet";
        chatSubtitleEl.textContent = "Add a friend to start a conversation.";
        renderDmRail();
        return;
    }

    if (forwarded) return; // consumeForwardedCall already opened the caller's chat

    const params = new URLSearchParams(window.location.search);
    const requestedConversationId = parseInt(params.get("conversationId"), 10);
    const requestedFriendId = parseInt(params.get("friendId"), 10);

    if (requestedConversationId && conversations.some((c) => c.id === requestedConversationId)) {
        selectConversation(requestedConversationId);
    } else if (friends.length) {
        const initialFriend = friends.find((f) => f.friend.id === requestedFriendId) || friends[0];
        selectFriend(initialFriend.friend.id);
    } else {
        renderDmRail();
    }
}

// If the server view forwarded an accepted incoming call ring via sessionStorage,
// restore that state and join the call here.
async function consumeForwardedCall() {
    let raw = null;
    try { raw = sessionStorage.getItem("chronix_incoming_call"); } catch (_) { return false; }
    if (!raw) return false;
    try { sessionStorage.removeItem("chronix_incoming_call"); } catch (_) {}

    let data;
    try { data = JSON.parse(raw); } catch (_) { return false; }
    if (!data || data.conversationId == null || data.fromUserId == null) return false;

    pendingRing = { conversationId: data.conversationId, fromUserId: data.fromUserId };
    const convo = conversations.find((c) => c.id === data.conversationId);
    if (convo) await selectConversation(convo.id);
    else await selectFriend(data.fromUserId); // fallback — shouldn't normally happen
    await acceptCall();                       // we already agreed to the call on the server view
    return true;
}

sendBtn.addEventListener("click", sendMessage);
chatInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendMessage();
});

function dmSendStopTyping() {
    if (!activeConversationId) return;
    getHubConnection().invoke("StopTypingDm", String(activeConversationId)).catch(() => {});
}

chatInputEl.addEventListener("input", () => {
    if (!activeConversationId) return;
    clearTimeout(dmTypingOutTimer);
    getHubConnection().invoke("StartTypingDm", String(activeConversationId)).catch(() => {});
    dmTypingOutTimer = setTimeout(dmSendStopTyping, 4000);
});

// Emoji insertion + file attachment from the composer buttons, and dropping
// files from Explorer straight onto the chat. Picked/dropped files are staged
// above the input — they only actually send once the user hits send.
if (window.ChronixCompose) {
    attachmentStaging = ChronixCompose.createAttachmentStaging(document.getElementById("dm-attachment-preview"));
    ChronixCompose.attachEmojiButton(document.getElementById("dm-emoji-btn"), chatInputEl);
    ChronixCompose.attachFileButton(document.getElementById("dm-attach-btn"), (att) => attachmentStaging.add(att));
    ChronixCompose.attachDropZone(document.querySelector(".chat-area"), (att) => attachmentStaging.add(att));
    if (window.ChronixGif) ChronixGif.attachGifButton(document.getElementById("dm-gif-btn"), (att) => attachmentStaging.add(att));
}

async function dmSafeNavigate(url) {
    if (window.parent !== window) {
        // Shell mode: the overlay hides but the frame (and active call) stays alive
        window.parent.postMessage({ type: 'navigate', url }, '*');
        return;
    }
    // Standalone / dev fallback
    if (callConversationId) {
        if (!confirm(t("confirm.leaveCall"))) return;
        endCall();
    }
    window.location.href = url;
}

document.getElementById("home-link").addEventListener("click", () => dmSafeNavigate("../../index.html"));

// Clicking the DM icon again toggles back to the server view.
document.getElementById("dm-home-toggle").addEventListener("click", () => dmSafeNavigate("../../index.html"));

// Voice-call controls
document.getElementById("dm-call-btn").addEventListener("click", startCall);
document.getElementById("dm-hangup-btn").addEventListener("click", endCall);
document.getElementById("dm-accept-call").addEventListener("click", acceptCall);
document.getElementById("dm-decline-call").addEventListener("click", declineCall);
document.getElementById("dm-call-invite-btn").addEventListener("click", () => {
    if (!callConversationId) return;
    const me = myUserId();
    const inCall = new Set([me, ...Object.keys(callPeers).map(Number), ...callPendingRings]);
    const candidates = friends.map((f) => f.friend).filter((u) => !inCall.has(u.id));
    openFriendPicker({
        title: t("dm.inviteFriendToCallTitle"),
        hint: t("dm.inviteFriendToCallHint"),
        candidates,
        multi: false,
        submitLabel: t("action.invite"),
        onSubmit: async ([userId]) => { await inviteFriendToCall(userId); },
    });
});

// Resizes a picked image to a small data URL — same pipeline as server icons
// (renderer.js's fileToIconDataUrl), duplicated here since this page doesn't
// share a module with the server view for it.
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

// ── Reusable friend picker (group creation, adding a member, inviting to a call) ──
let friendPickerState = null;

function openFriendPicker({ title, hint = "", candidates, multi = true, showGroupName = false, submitLabel = "OK", onSubmit }) {
    friendPickerState = { onSubmit, selected: new Set(), iconDataUrl: null };

    document.getElementById("friend-picker-title").textContent = title;
    document.getElementById("friend-picker-hint").textContent = hint;
    document.getElementById("friend-picker-error").textContent = "";
    document.getElementById("friend-picker-submit").textContent = submitLabel;

    const groupNameInput = document.getElementById("friend-picker-group-name");
    groupNameInput.style.display = showGroupName ? "block" : "none";
    groupNameInput.value = "";

    const iconRow = document.getElementById("friend-picker-icon-row");
    const iconPreview = document.getElementById("friend-picker-icon-preview");
    const iconFile = document.getElementById("friend-picker-icon-file");
    iconRow.style.display = showGroupName ? "flex" : "none";
    iconPreview.style.backgroundImage = "";
    iconFile.value = "";

    const listEl = document.getElementById("friend-picker-list");
    listEl.innerHTML = "";
    if (candidates.length === 0) {
        listEl.innerHTML = `<div style="color:#8a93a6; font-size:13px;">${t("dm.noMatchingFriends")}</div>`;
    }
    candidates.forEach((u) => {
        const name = u.displayName || u.username;
        const row = document.createElement("label");
        row.style.cssText = "display:flex; align-items:center; gap:8px; padding:6px 4px; cursor:pointer; font-size:14px;";
        const input = document.createElement("input");
        input.type = multi ? "checkbox" : "radio";
        input.name = "friend-picker-choice";
        input.addEventListener("change", () => {
            if (multi) {
                if (input.checked) friendPickerState.selected.add(u.id);
                else friendPickerState.selected.delete(u.id);
            } else {
                friendPickerState.selected = new Set([u.id]);
            }
        });
        row.appendChild(input);
        const span = document.createElement("span");
        span.textContent = name;
        row.appendChild(span);
        listEl.appendChild(row);
    });

    document.getElementById("friend-picker-modal").style.display = "flex";
}

function closeFriendPicker() {
    document.getElementById("friend-picker-modal").style.display = "none";
    friendPickerState = null;
}

document.getElementById("friend-picker-cancel").addEventListener("click", closeFriendPicker);
document.getElementById("friend-picker-icon-file").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !friendPickerState) return;
    try {
        const dataUrl = await fileToIconDataUrl(file);
        friendPickerState.iconDataUrl = dataUrl;
        const preview = document.getElementById("friend-picker-icon-preview");
        preview.style.backgroundImage = `url("${dataUrl}")`;
        preview.style.backgroundSize = "cover";
        preview.style.backgroundPosition = "center";
    } catch (_) { /* leave the previous preview/selection untouched */ }
});
document.getElementById("friend-picker-submit").addEventListener("click", async () => {
    if (!friendPickerState) return;
    const errEl = document.getElementById("friend-picker-error");
    const selectedIds = [...friendPickerState.selected];
    if (selectedIds.length === 0) { errEl.textContent = t("error.selectAtLeastOne"); return; }
    const groupName = document.getElementById("friend-picker-group-name").value.trim() || null;
    try {
        await friendPickerState.onSubmit(selectedIds, groupName, friendPickerState.iconDataUrl);
        closeFriendPicker();
    } catch (err) {
        errEl.textContent = err.message;
    }
});

// ── Group chats ──────────────────────────────────────────────────────────────

document.getElementById("add-group-btn").addEventListener("click", () => {
    openFriendPicker({
        title: t("dm.createGroup"),
        hint: t("dm.createGroupHint"),
        candidates: friends.map((f) => f.friend),
        multi: true,
        showGroupName: true,
        submitLabel: t("common.create"),
        onSubmit: async (memberIds, groupName, iconUrl) => {
            const convo = await api.post("/dm/conversations", { isGroup: true, memberIds, groupName, iconUrl });
            if (!conversations.some((c) => c.id === convo.id)) conversations.push(convo);
            renderDmRail();
            await selectConversation(convo.id);
        },
    });
});

document.getElementById("dm-add-member-btn").addEventListener("click", () => {
    if (!activeConversation || !activeConversation.isGroup) return;
    const memberIds = new Set(activeConversation.members.map((m) => m.id));
    const candidates = friends.map((f) => f.friend).filter((u) => !memberIds.has(u.id));
    openFriendPicker({
        title: t("dm.addMember"),
        hint: t("dm.addMemberHint", { name: conversationDisplayName(activeConversation) }),
        candidates,
        multi: false,
        submitLabel: t("action.addSubmit"),
        onSubmit: async ([userId]) => {
            const updated = await api.post(`/dm/conversations/${activeConversation.id}/members`, { userId });
            const idx = conversations.findIndex((c) => c.id === updated.id);
            if (idx >= 0) conversations[idx] = updated; else conversations.push(updated);
            if (activeConversationId === updated.id) await selectConversation(updated.id);
        },
    });
});

// Profile dropdown (top right) → status picker + Settings, same as the server view.
document.getElementById("profile-btn").addEventListener("click", (e) => {
    if (e.target.closest("#profile-menu")) return; // clicks inside the menu are handled separately
    const menu = document.getElementById("profile-menu");
    menu.style.display = menu.style.display === "block" ? "none" : "block";
});
document.getElementById("profile-settings-btn").addEventListener("click", () => {
    // So the Settings page's close button returns here instead of the server view.
    sessionStorage.setItem("chronix_settings_return", "html/directmessages/directmessages.html");
    // Two "../" to reach the app root (this page lives at html/directmessages/),
    // then the root-relative path — matches shell.js's navigation normalization
    // (see handleNavigate) as well as the plain-browser relative-path fallback.
    dmSafeNavigate("../../html/settings/settings.html");
});
document.addEventListener("click", (e) => {
    const menu = document.getElementById("profile-menu");
    const btn = document.getElementById("profile-btn");
    if (menu && menu.style.display === "block" && !btn.contains(e.target)) menu.style.display = "none";
});

// ── Automatic presence: away after 5 min idle, back online on activity ───────
let dmManualHold = false; // true when the user manually picked Busy/Offline
let dmIdleTimer = null;
const DM_IDLE_MS = 5 * 60 * 1000;
async function dmSetPresence(status) {
    try {
        const conn = await ensureHubStarted();
        await conn.invoke("UpdatePresence", status);
    } catch (_) { /* offline */ }
}
function dmResetIdle() {
    clearTimeout(dmIdleTimer);
    if (dmManualHold) return;
    dmIdleTimer = setTimeout(() => { if (!dmManualHold) dmSetPresence(2); }, DM_IDLE_MS); // → Away
}
function dmOnActivity() {
    if (dmManualHold) return;
    const me = currentUser();
    if (me && me.status === 2) dmSetPresence(1); // Away → Online
    dmResetIdle();
}

// Manual status pick from the profile dropdown.
document.querySelectorAll(".profile-status-opt").forEach((opt) => {
    opt.addEventListener("click", () => {
        const status = parseInt(opt.dataset.status, 10);
        document.getElementById("profile-menu").style.display = "none";
        dmManualHold = status === 0 || status === 3; // Offline/Busy = hold (no auto idle/online)
        dmSetPresence(status);
        if (!dmManualHold) dmResetIdle();
    });
});

["mousemove", "keydown", "mousedown", "touchstart", "wheel"].forEach((ev) =>
    document.addEventListener(ev, dmOnActivity, { passive: true }));
ensureHubStarted().then(dmResetIdle).catch(() => {});

// Shell sends this when the user clicks "Auflegen" in the persistent call bar
window.addEventListener('message', ({ data }) => {
    if (data && data.type === 'shell-end-call') endCall();
});

if (window.ChronixInbox) ChronixInbox.init(document.getElementById("inbox-btn"));
const __initPromise = init();

// ── Topbar quick search (Ctrl/Cmd+K) ─────────────────────────────────────────
// Client-side only, scoped to what's already loaded on this page: friends and
// existing DM/group conversations (servers/channels aren't loaded here — jump
// there via the home icon instead).
if (window.ChronixSearch) {
    const searchInput = document.querySelector(".search");
    if (searchInput) {
        ChronixSearch.attach(searchInput, (query) => {
            const q = query.toLowerCase();
            const results = [];

            friends
                .filter((f) => (f.friend.displayName || f.friend.username).toLowerCase().includes(q))
                .forEach((f) => {
                    const name = f.friend.displayName || f.friend.username;
                    results.push({
                        icon: initials(name),
                        label: name,
                        sub: "Direct Message",
                        onSelect: () => selectFriend(f.friend.id),
                    });
                });

            conversations
                .filter((c) => c.isGroup)
                .filter((c) => conversationDisplayName(c).toLowerCase().includes(q))
                .forEach((c) => results.push({
                    icon: initials(conversationDisplayName(c)),
                    label: conversationDisplayName(c),
                    sub: "Group",
                    onSelect: () => selectConversation(c.id),
                }));

            return results;
        });
    }
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        initials, t, escapeHtml, formatTime, currentUser, myUserId, conversationDisplayName, friendName,
        getAvatarUrl, applyAvatar,
        updatePresenceDots, onPresenceChanged, dmApplyOwnStatus, renderCurrentUser,
        renderServerBar,
        renderDmRail, showDmRailContextMenu, closeDmRailContextMenu,
        appendMessage, updateMessage, removeMessage,
        renderMessageReactions, toggleReaction, openEmojiPicker, closeEmojiPicker,
        getHubConnection, ensureHubStarted, maybeNotify,
        selectFriend, selectConversation,
        toggleDmOptionsMenu, closeDmOptionsMenu, afterFriendRemovedOrBlocked,
        removeCurrentDmFriend, blockCurrentDmFriend, leaveGroup, leaveCurrentGroup,
        sendMessage,
        refreshCallIceServers, createCallPeerFor, closeCallPeer, handleCallPeerGone,
        startCall, acceptCall, signalEndCall, declineCall, endCall, relocateActiveCall, inviteFriendToCall,
        showCallBar, hideCallBar, showIncomingCall, hideIncomingCall,
        init, consumeForwardedCall,
        updateDmTypingIndicator, dmClearTypingUser, dmMarkTyping, dmSendStopTyping,
        dmSafeNavigate, fileToIconDataUrl,
        openFriendPicker, closeFriendPicker,
        dmSetPresence, dmResetIdle, dmOnActivity,
        callPeers, remoteCallAudios, renderedIds, dmTypingUsers, callPendingRings,
        getReactionsByMessage: () => reactionsByMessage,
        setFriends: (arr) => { friends = arr; },
        setConversations: (arr) => { conversations = arr; },
        getFriends: () => friends,
        getConversations: () => conversations,
        getActiveConversation: () => activeConversation,
        getActiveFriendId: () => activeFriendId,
        getActiveConversationId: () => activeConversationId,
        getCallConversationId: () => callConversationId,
        getCallLocalStream: () => callLocalStream,
        getPendingRing: () => pendingRing,
        getFriendPickerState: () => friendPickerState,
        getDmManualHold: () => dmManualHold,
        getInitPromise: () => __initPromise,
    };
}
