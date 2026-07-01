// SignalR hub lives next to the API (strip the trailing "/api").
const HUB_URL = API_BASE_URL.replace(/\/api$/, "") + "/hubs/chat";

const convoByFriend = {};      // friendId -> conversationId
const renderedIds = new Set(); // message ids currently on screen (reset on conversation switch)
let reactionsByMessage = {};   // messageId -> [{ id, messageId, userId, username, emoji }]
let friends = [];
let activeFriendId = null;
let activeConversationId = null;
let hubConnection = null;

const dmTypingIndicatorEl = document.getElementById("dm-typing-indicator");
const dmTypingUsers = new Map(); // userId -> { username, timer }
let dmTypingOutTimer = null;    // debounce for outgoing StartTypingDm

function updateDmTypingIndicator() {
    const names = [...dmTypingUsers.values()].map((u) => u.username);
    if (!names.length) { dmTypingIndicatorEl.style.display = "none"; return; }
    const label = names.length === 1
        ? `<span>${escapeHtml(names[0])} schreibt</span>`
        : `<span>${names.map(escapeHtml).join(", ")} schreiben</span>`;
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

// ── Voice-call state (1:1 within a DM) ──────────────────────────────────────
let callPeer = null;            // active RTCPeerConnection
let callLocalStream = null;     // our microphone stream
let callPartnerId = null;       // the other user's id
let callConversationId = null;  // conversation the call belongs to
let pendingOffer = null;        // incoming offer awaiting accept/decline
let pendingCandidates = [];     // ICE candidates buffered while user hasn't accepted yet
let remoteCallAudio = null;     // <audio> element playing the remote voice
let callIceServers = [{ urls: "stun:stun.l.google.com:19302" }];

const dmRailEl = document.getElementById("dm-rail");
const serverListEl = document.getElementById("server-list");
const chatTitleEl = document.getElementById("dm-chat-title");
const chatSubtitleEl = document.getElementById("dm-chat-subtitle");
const messagesEl = document.getElementById("dm-chat-messages");
const chatInputEl = document.getElementById("dm-chat-input");
const sendBtn = document.getElementById("dm-send-btn");

function initials(name) {
    return (name || "?").slice(0, 1).toUpperCase();
}

// Render user-supplied text as plain text, never HTML, to avoid breaking the
// layout (or injecting markup) when a message contains "<", "&" etc.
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

function renderFriendRail() {
    dmRailEl.querySelectorAll(".avatar").forEach((el) => el.remove());

    friends.forEach((f) => {
        const name = f.friend.displayName || f.friend.username;
        const el = document.createElement("div");
        el.className = "avatar" + (f.friend.id === activeFriendId ? " active" : "");
        el.dataset.color = "1";
        el.title = name;
        el.textContent = initials(name);
        el.addEventListener("click", () => selectFriend(f.friend.id));
        dmRailEl.appendChild(el);
    });
}

// ── Message rendering ──────────────────────────────────────────────────────

function appendMessage(msg) {
    // Both the POST response and the realtime echo carry the same message, so
    // dedupe by id to render each message exactly once.
    if (renderedIds.has(msg.id)) return;
    renderedIds.add(msg.id);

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
    messagesEl.appendChild(el);
    renderMessageReactions(msg.id);
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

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
    add.title = "Reaktion hinzufügen";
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
        alert(`Reaktion fehlgeschlagen: ${err.message}`);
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
            label = "Direktnachricht";
            onClick = () => selectFriend(n.authorId);
        } else if (n.kind === "channel") {
            label = "Server Nachricht";
            onClick = () => { window.location.href = "../../index.html"; };
        } else {
            label = "Benachrichtigung";
            onClick = () => {};
        }
        ChronixInbox.addItem({ authorName: n.authorName || "Unbekannt", label, time: n.createdAt, onClick });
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
                text: "hat dir eine Freundschaftsanfrage gesendet",
                avatarName: n.senderName,
                onClick: navigate,
            });
        }
        if (window.ChronixInbox) {
            ChronixInbox.addItem({ authorName: n.senderName, label: "Freundschaftsanfrage", time: n.createdAt, onClick: navigate });
        }
    });

    // ── Voice-call signaling (reuses the hub's user-targeted offer/answer) ──
    hubConnection.on("ReceiveOffer", ({ channelId, fromUserId, sdpOffer }) => {
        // Incoming DM call — stash the offer and show the accept/decline prompt.
        pendingOffer = { channelId, fromUserId, sdpOffer };
        showIncomingCall(fromUserId);
    });
    hubConnection.on("ReceiveAnswer", async ({ sdpAnswer }) => {
        if (!callPeer) return;
        try { await callPeer.setRemoteDescription(sdpAnswer); } catch (_) {}
        showCallBar("In call");
    });
    hubConnection.on("ReceiveIceCandidate", async ({ candidate }) => {
        if (!candidate) return;
        if (callPeer) {
            try { await callPeer.addIceCandidate(candidate); } catch (_) {}
        } else if (pendingOffer) {
            pendingCandidates.push(candidate);
        }
    });
    // The other party declined or hung up — stop ringing and tear down locally
    // (notify=false so we don't bounce an EndCall straight back at them).
    hubConnection.on("CallEnded", () => {
        hideIncomingCall();
        endCall(false);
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

async function selectFriend(friendId) {
    activeFriendId = friendId;
    const friend = friends.find((f) => f.friend.id === friendId);
    if (!friend) return;

    const name = friend.friend.displayName || friend.friend.username;
    chatTitleEl.textContent = name;
    chatSubtitleEl.textContent = statusInfo(friend.friend.status).label;
    renderFriendRail();

    messagesEl.innerHTML = "";
    renderedIds.clear();
    reactionsByMessage = {};
    closeEmojiPicker();
    dmTypingUsers.forEach((e) => clearTimeout(e.timer));
    dmTypingUsers.clear();
    updateDmTypingIndicator();

    try {
        // Opens the 1:1 conversation (returns the existing one if it already exists).
        const convo = await api.post("/dm/conversations", { recipientUserId: friendId, isGroup: false });
        convoByFriend[friendId] = convo.id;

        const conn = await ensureHubStarted();
        // Leave the previously open conversation group, join the new one.
        if (activeConversationId && activeConversationId !== convo.id) {
            try { await conn.invoke("LeaveConversation", String(activeConversationId)); } catch (_) {}
        }
        activeConversationId = convo.id;
        await conn.invoke("JoinConversation", String(convo.id));

        // History comes back newest-first; reverse so the oldest is at the top.
        const history = await api.get(`/dm/conversations/${convo.id}/messages`);
        history.reverse().forEach(appendMessage);

        try {
            const reactions = await api.get(`/dm/conversations/${convo.id}/reactions`);
            reactions.forEach((r) => {
                (reactionsByMessage[r.messageId] = reactionsByMessage[r.messageId] || []).push(r);
            });
            Object.keys(reactionsByMessage).forEach((mid) => renderMessageReactions(mid));
        } catch (_) { /* no reactions / ignore */ }
    } catch (err) {
        chatSubtitleEl.textContent = `Error loading conversation: ${err.message}`;
    }
}

// ── DM header options menu (remove / block the currently open friend) ───────

function toggleDmOptionsMenu() {
    if (!activeFriendId) return;
    const menu = document.getElementById("dm-options-menu");
    menu.style.display = menu.style.display === "block" ? "none" : "block";
}

function closeDmOptionsMenu() {
    const menu = document.getElementById("dm-options-menu");
    if (menu) menu.style.display = "none";
}

async function afterFriendRemovedOrBlocked() {
    activeFriendId = null;
    activeConversationId = null;
    chatTitleEl.textContent = "Direct Messages";
    chatSubtitleEl.textContent = "Select a friend to start chatting.";
    messagesEl.innerHTML = "";
    renderedIds.clear();
    friends = await api.get("/friendships");
    renderFriendRail();
    // Keep the Friends panel (index.html/friends.js) in sync if it's currently open.
    if (typeof loadFriends === "function") loadFriends();
}

async function removeCurrentDmFriend() {
    closeDmOptionsMenu();
    const friend = friends.find((f) => f.friend.id === activeFriendId);
    if (!friend) return;
    const name = friend.friend.displayName || friend.friend.username;
    if (!confirm(`"${name}" wirklich aus der Freundesliste entfernen?`)) return;
    try {
        await api.delete(`/friendships/${friend.id}`);
        await afterFriendRemovedOrBlocked();
    } catch (err) {
        alert(`Konnte Freund nicht entfernen: ${err.message}`);
    }
}

async function blockCurrentDmFriend() {
    closeDmOptionsMenu();
    const friend = friends.find((f) => f.friend.id === activeFriendId);
    if (!friend) return;
    const name = friend.friend.displayName || friend.friend.username;
    if (!confirm(`"${name}" wirklich blockieren? Ihr seid danach keine Freunde mehr und die Person kann dir keine Anfragen mehr senden.`)) return;
    try {
        await api.patch(`/friendships/${friend.id}/block`);
        await afterFriendRemovedOrBlocked();
    } catch (err) {
        alert(`Konnte Nutzer nicht blockieren: ${err.message}`);
    }
}

document.getElementById("dm-options-btn").addEventListener("click", toggleDmOptionsMenu);
document.getElementById("dm-remove-friend-btn").addEventListener("click", removeCurrentDmFriend);
document.getElementById("dm-block-friend-btn").addEventListener("click", blockCurrentDmFriend);
document.addEventListener("click", (e) => {
    const menu = document.getElementById("dm-options-menu");
    const btn = document.getElementById("dm-options-btn");
    if (menu && menu.style.display === "block" && !menu.contains(e.target) && !btn.contains(e.target)) {
        menu.style.display = "none";
    }
});

async function sendMessage(extra) {
    if (!activeConversationId) return;
    const text = chatInputEl.value.trim();
    const attachments = (extra && extra.attachments) || [];
    if (!text && !attachments.length) return;

    chatInputEl.value = "";
    clearTimeout(dmTypingOutTimer);
    dmSendStopTyping();
    try {
        const msg = await api.post(`/dm/conversations/${activeConversationId}/messages`, { content: text, attachments });
        appendMessage(msg); // realtime echo for the same id is deduped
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

function createCallPeer(partnerId, conversationId) {
    callPartnerId = partnerId;
    callConversationId = conversationId;

    const pc = new RTCPeerConnection({ iceServers: callIceServers });

    if (callLocalStream) {
        callLocalStream.getTracks().forEach((t) => pc.addTrack(t, callLocalStream));
    }

    pc.onicecandidate = (e) => {
        if (e.candidate) {
            getHubConnection()
                .invoke("SendIceCandidate", String(conversationId), String(partnerId), e.candidate)
                .catch(() => {});
        }
    };

    pc.ontrack = (e) => {
        if (!remoteCallAudio) {
            remoteCallAudio = document.createElement("audio");
            remoteCallAudio.autoplay = true;
            document.body.appendChild(remoteCallAudio);
        }
        remoteCallAudio.srcObject = e.streams[0];
    };

    // If the connection drops (other side hung up, network died), tear down.
    pc.onconnectionstatechange = () => {
        if (["failed", "disconnected", "closed"].includes(pc.connectionState)) endCall();
    };

    return pc;
}

async function startCall() {
    if (callPeer) return;                          // already in/placing a call
    if (!activeConversationId || !activeFriendId) return;

    try {
        callLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
        alert(`Could not access your microphone: ${err.message}`);
        return;
    }

    await refreshCallIceServers();
    await ensureHubStarted();

    callPeer = createCallPeer(activeFriendId, activeConversationId);
    const offer = await callPeer.createOffer();
    await callPeer.setLocalDescription(offer);
    await getHubConnection().invoke("SendOffer", String(activeConversationId), String(activeFriendId), offer);

    showCallBar("Calling…");
}

async function acceptCall() {
    if (!pendingOffer) return;
    const { channelId, fromUserId, sdpOffer } = pendingOffer;
    pendingOffer = null;
    hideIncomingCall();

    try {
        callLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
        alert(`Could not access your microphone: ${err.message}`);
        return;
    }

    await refreshCallIceServers();

    callPeer = createCallPeer(fromUserId, channelId);
    await callPeer.setRemoteDescription(sdpOffer);
    for (const c of pendingCandidates) {
        try { await callPeer.addIceCandidate(c); } catch (_) {}
    }
    pendingCandidates = [];
    const answer = await callPeer.createAnswer();
    await callPeer.setLocalDescription(answer);
    await getHubConnection().invoke("SendAnswer", String(channelId), String(fromUserId), answer);

    showCallBar("In call");
}

// Notify the other party that we declined/hung up so their "Calling…" UI clears.
function signalEndCall(conversationId, targetUserId) {
    if (conversationId == null || targetUserId == null) return;
    getHubConnection().invoke("EndCall", String(conversationId), String(targetUserId)).catch(() => {});
}

function declineCall() {
    if (pendingOffer) signalEndCall(pendingOffer.channelId, pendingOffer.fromUserId);
    pendingOffer = null;
    pendingCandidates = [];
    hideIncomingCall();
}

// notify=false when we're tearing down because the *other* side already ended it.
function endCall(notify = true) {
    if (notify) signalEndCall(callConversationId, callPartnerId);
    if (callPeer) { callPeer.close(); callPeer = null; }
    if (callLocalStream) { callLocalStream.getTracks().forEach((t) => t.stop()); callLocalStream = null; }
    if (remoteCallAudio) { remoteCallAudio.srcObject = null; remoteCallAudio.remove(); remoteCallAudio = null; }
    pendingOffer = null;
    pendingCandidates = [];
    callPartnerId = null;
    callConversationId = null;
    hideCallBar();
}

function friendName(userId) {
    const f = friends.find((x) => String(x.friend.id) === String(userId));
    return f ? (f.friend.displayName || f.friend.username) : `User ${userId}`;
}

function showCallBar(status) {
    document.getElementById("dm-call-status").textContent = status;
    document.getElementById("dm-call-bar").style.display = "flex";
    const partnerName = callPartnerId ? friendName(callPartnerId) : '';
    window.parent.postMessage({ type: 'dm-call-active', partnerName }, '*');
}
function hideCallBar() {
    document.getElementById("dm-call-bar").style.display = "none";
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

async function init() {
    renderCurrentUser();
    renderServerBar();

    try {
        friends = await api.get("/friendships");
    } catch (err) {
        chatSubtitleEl.textContent = `Error loading friends: ${err.message}`;
        return;
    }

    // Start the realtime connection up front so messages arrive even before the
    // first conversation is opened.
    try { await ensureHubStarted(); } catch (_) {}

    // A call accepted from the server view is forwarded here — pick it up and
    // connect it, so the user lands directly in the call.
    const forwarded = consumeForwardedCall();

    if (!friends.length) {
        chatTitleEl.textContent = "No friends yet";
        chatSubtitleEl.textContent = "Add a friend to start a conversation.";
        renderFriendRail();
        return;
    }

    if (forwarded) return; // consumeForwardedCall already opened the caller's chat

    const params = new URLSearchParams(window.location.search);
    const requestedId = parseInt(params.get("friendId"), 10);
    const initialFriend = friends.find((f) => f.friend.id === requestedId) || friends[0];
    selectFriend(initialFriend.friend.id);
}

// If the server view forwarded an accepted incoming call (offer + buffered ICE
// candidates) via sessionStorage, restore that state and answer it here.
function consumeForwardedCall() {
    let raw = null;
    try { raw = sessionStorage.getItem("chronix_incoming_call"); } catch (_) { return false; }
    if (!raw) return false;
    try { sessionStorage.removeItem("chronix_incoming_call"); } catch (_) {}

    let data;
    try { data = JSON.parse(raw); } catch (_) { return false; }
    if (!data || !data.sdpOffer || !data.fromUserId) return false;

    pendingOffer = { channelId: data.channelId, fromUserId: data.fromUserId, sdpOffer: data.sdpOffer };
    pendingCandidates = Array.isArray(data.candidates) ? data.candidates.slice() : [];
    selectFriend(data.fromUserId); // show the caller's conversation
    acceptCall();                  // we already agreed to the call on the server view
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

// Emoji insertion + file attachment from the composer buttons.
if (window.ChronixCompose) {
    ChronixCompose.attachEmojiButton(document.getElementById("dm-emoji-btn"), chatInputEl);
    ChronixCompose.attachFileButton(document.getElementById("dm-attach-btn"), (att) => sendMessage({ attachments: [att] }));
}

async function dmSafeNavigate(url) {
    if (window.parent !== window) {
        // Shell mode: the overlay hides but the frame (and active call) stays alive
        window.parent.postMessage({ type: 'navigate', url }, '*');
        return;
    }
    // Standalone / dev fallback
    if (callPeer) {
        if (!confirm("Du bist in einem Anruf. Beim Verlassen wird der Anruf beendet.\nTrotzdem fortfahren?")) return;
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
init();
