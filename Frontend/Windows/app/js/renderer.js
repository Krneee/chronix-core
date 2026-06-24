const channelInfo = {
    general: { subtitle: "This is the central place for everything important." },
    announcements: { subtitle: "Important news about the server." },
    projects: { subtitle: "Everything about ongoing projects." },
    design: { subtitle: "Design ideas and feedback." },
    feedback: { subtitle: "Tell us what we can do better." },
    support: { subtitle: "We help each other out here." },
};

const channels = {
    general: [
        {
            author: "Chronix Bot",
            bot: true,
            color: 1,
            time: "09:15",
            dateLabel: "Tuesday, May 14, 2024",
            html: "Welcome to our server! 👋<br>Glad to have you here. Please read our <span class=\"mention\">#rules</span> and feel free to introduce yourself in <span class=\"mention\">#introductions</span>.",
        },
        {
            author: "Lena",
            color: 2,
            time: "09:32",
            html: "Hi everyone! I'm new here 🙂",
        },
        {
            author: "MaxMustermann",
            color: 1,
            time: "09:34",
            html: "Welcome <span class=\"mention\">@Lena</span>! Have fun in the community!",
        },
        {
            author: "DevJonas",
            color: 3,
            time: "09:40",
            html: "Feel free to reach out if you have any questions!",
            code: {
                lang: "JS",
                lines: [
                    "<span class=\"kw\">function</span> <span class=\"fn\">greet</span>(name) {",
                    "    <span class=\"kw\">return</span> <span class=\"str\">`Hello ${name}!`</span>;",
                    "}",
                    "",
                    "console.log(<span class=\"fn\">greet</span>(<span class=\"str\">'Community'</span>));",
                ],
            },
            reactions: [{ emoji: "❤", count: 12 }],
        },
        {
            author: "Lena",
            color: 2,
            time: "09:42",
            html: "Thanks! Looking forward to chatting here :)",
            reactions: [{ emoji: "❤", count: 5 }],
        },
    ],
    announcements: [
        { author: "Chronix Bot", bot: true, color: 1, time: "08:00", html: "Today from 6 PM: Community update." },
    ],
    projects: [
        { author: "DevJonas", color: 3, time: "10:12", html: "New project board is live." },
    ],
    design: [],
    feedback: [],
    support: [],
};

const voiceChannelMeta = {
    lounge: { name: "Lounge", locked: false },
    gaming: { name: "Gaming", locked: false },
    meeting: { name: "Meeting", locked: true },
};

const messagesEl = document.getElementById("chat-messages");
const chatTitleEl = document.getElementById("chat-title");
const chatSubtitleEl = document.getElementById("chat-subtitle");
const chatInputEl = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const memberListEl = document.getElementById("member-list");
const onlineCountEl = document.getElementById("online-count");
const dmListEl = document.getElementById("dm-list");

let activeChannel = "general";

// ── Server state (loaded from the backend, no longer hardcoded) ─────────────
let myServers = [];
let activeServerId = null;
let activeChannelId = null;
let msgHub = null;
const renderedMsgIds = new Set();
const serverRailItems = document.getElementById("server-rail-items");

function initials(name) {
    return (name || "?").slice(0, 1).toUpperCase();
}

function escapeHtml(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "";
    return div.innerHTML;
}

function renderCurrentUser() {
    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (!user) return;

    const displayName = user.displayName || user.username;

    document.querySelectorAll(".profile .avatar, .user-bar .avatar").forEach((el) => {
        el.textContent = initials(displayName);
    });

    const profileNameEl = document.querySelector(".profile-name");
    if (profileNameEl) {
        profileNameEl.innerHTML = `${displayName} <span class="caret">▾</span>`;
    }
}

function renderMessages(channel) {
    messagesEl.innerHTML = "";
    let lastDate = null;

    (channels[channel] || []).forEach((msg) => {
        if (msg.dateLabel && msg.dateLabel !== lastDate) {
            lastDate = msg.dateLabel;
            const divider = document.createElement("div");
            divider.className = "date-divider";
            divider.textContent = msg.dateLabel;
            messagesEl.appendChild(divider);
        }

        const el = document.createElement("div");
        el.className = "message";

        let codeHtml = "";
        if (msg.code) {
            codeHtml = `
                <div class="code-block">
                    <span class="code-lang">${msg.code.lang}</span>
                    ${msg.code.lines.map((l) => l || "&nbsp;").join("<br>")}
                </div>
            `;
        }

        let reactionsHtml = "";
        if (msg.reactions && msg.reactions.length) {
            reactionsHtml = `
                <div class="reactions">
                    ${msg.reactions.map((r) => `<span class="reaction">${r.emoji} ${r.count}</span>`).join("")}
                </div>
            `;
        }

        el.innerHTML = `
            <div class="avatar" data-color="${msg.color}">${initials(msg.author)}</div>
            <div class="message-content">
                <div class="message-header">
                    <span class="author">${msg.author}</span>
                    ${msg.bot ? '<span class="bot-badge">BOT</span>' : ""}
                    <span class="time">${msg.time}</span>
                </div>
                <div class="text">${msg.html}</div>
                ${codeHtml}
                ${reactionsHtml}
            </div>
        `;
        messagesEl.appendChild(el);
    });
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function renderDirectMessages() {
    try {
        const friends = await api.get("/friendships");
        dmListEl.innerHTML = "";

        friends.forEach((f) => {
            const name = f.friend.displayName || f.friend.username;
            const isOnline = f.friend.status === 1;
            const el = document.createElement("div");
            el.className = "dm-item";
            el.innerHTML = `
                <div class="avatar" data-color="1">${initials(name)}</div>
                <div class="dm-info">
                    <div class="name">${name}</div>
                    <div class="sub"><span class="status-dot ${isOnline ? "online" : "offline"}"></span> ${isOnline ? "Online" : "Offline"}</div>
                </div>
            `;
            el.addEventListener("click", () => {
                window.location.href = `html/directmessages/directmessages.html?friendId=${f.friend.id}`;
            });
            dmListEl.appendChild(el);
        });
    } catch (err) {
        dmListEl.innerHTML = `<div class="dm-item">Error loading friends: ${err.message}</div>`;
    }
}

function toggleVoiceChannel(id) {
    const meta = voiceChannelMeta[id];
    if (!meta) return;

    if (currentVoiceChannelId === id) {
        leaveVoiceChannel();
    } else {
        joinVoiceChannel(id, meta.name, meta.locked);
    }
}

function switchChannel(channel) {
    activeChannel = channel;
    document.querySelectorAll(".channel[data-channel]").forEach((el) => {
        el.classList.toggle("active", el.dataset.channel === channel);
    });
    chatTitleEl.textContent = `# ${channel}`;
    chatSubtitleEl.textContent = (channelInfo[channel] && channelInfo[channel].subtitle) || "";
    chatInputEl.placeholder = `Message #${channel}`;
    renderMessages(channel);
}

// ── Channel messages (real, backed by the API + realtime hub) ───────────────

const MSG_HUB_URL = API_BASE_URL.replace(/\/api$/, "") + "/hubs/chat";

function getMsgHub() {
    if (msgHub) return msgHub;
    msgHub = new signalR.HubConnectionBuilder()
        .withUrl(MSG_HUB_URL, { accessTokenFactory: () => localStorage.getItem("chronix_token") })
        .withAutomaticReconnect()
        .build();
    msgHub.on("ReceiveMessage", (msg) => {
        if (msg.channelId === activeChannelId) appendChannelMessage(msg);
    });
    return msgHub;
}

async function ensureMsgHub() {
    const conn = getMsgHub();
    if (conn.state === signalR.HubConnectionState.Disconnected) await conn.start();
    return conn;
}

function appendChannelMessage(msg) {
    if (renderedMsgIds.has(msg.id)) return;
    renderedMsgIds.add(msg.id);
    const time = new Date(msg.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    const el = document.createElement("div");
    el.className = "message";
    el.innerHTML = `
        <div class="avatar" data-color="1">${initials(msg.authorName)}</div>
        <div class="message-content">
            <div class="message-header">
                <span class="author">${escapeHtml(msg.authorName)}</span>
                <span class="time">${time}</span>
            </div>
            <div class="text">${escapeHtml(msg.content)}</div>
        </div>
    `;
    messagesEl.appendChild(el);
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function sendMessage() {
    const text = chatInputEl.value.trim();
    if (!text || !activeChannelId) return;
    chatInputEl.value = "";
    try {
        const msg = await api.post("/messages", { channelId: activeChannelId, content: text });
        appendChannelMessage(msg); // realtime echo with the same id is deduped
    } catch (err) {
        chatInputEl.value = text;
        alert(`Could not send: ${err.message}`);
    }
}

// ── Channels ─────────────────────────────────────────────────────────────────

async function loadChannels(serverId) {
    try {
        const list = await api.get(`/servers/${serverId}/channels`);
        renderChannels(list);
    } catch (err) {
        document.getElementById("channel-list").innerHTML = `<div class="channel">Error: ${escapeHtml(err.message)}</div>`;
    }
}

function renderChannels(list) {
    const listEl = document.getElementById("channel-list");
    listEl.innerHTML = "";
    // The API serializes ChannelType as a string ("Text"/"Voice"); accept numbers too.
    const text = list
        .filter((c) => c.type === "Text" || c.type === 0)
        .sort((a, b) => a.position - b.position);

    text.forEach((ch) => {
        const item = document.createElement("div");
        item.className = "channel";
        item.dataset.channelId = ch.id;
        item.innerHTML = `<span class="hash">#</span> ${escapeHtml(ch.name)}`;
        item.addEventListener("click", () => selectChannel(ch));
        listEl.appendChild(item);
    });

    if (text.length) {
        selectChannel(text[0]);
    } else {
        activeChannelId = null;
        chatTitleEl.textContent = "No channels yet";
        chatSubtitleEl.textContent = "Create one with the + button.";
        messagesEl.innerHTML = "";
    }
}

async function selectChannel(ch) {
    activeChannelId = ch.id;
    document.querySelectorAll("#channel-list .channel").forEach((el) =>
        el.classList.toggle("active", el.dataset.channelId === String(ch.id)));
    chatTitleEl.textContent = `# ${ch.name}`;
    chatSubtitleEl.textContent = ch.topic || "";
    chatInputEl.placeholder = `Message #${ch.name}`;
    messagesEl.innerHTML = "";
    renderedMsgIds.clear();

    try {
        const conn = await ensureMsgHub();
        await conn.invoke("JoinChannel", String(ch.id)); // realtime updates for this channel
    } catch (_) { /* realtime is best-effort */ }

    try {
        const history = await api.get(`/messages/channel/${ch.id}`);
        history.reverse().forEach(appendChannelMessage); // history comes newest-first
    } catch (err) {
        // empty / ignore
    }
}

// ── Create-server / create-channel modals (Electron has no window.prompt) ─────

function openCreateServerModal() {
    document.getElementById("create-server-name").value = "";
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
    if (name.length < 2) { errEl.textContent = "Name must be at least 2 characters."; return; }
    try {
        const server = await api.post("/servers", { name, isPublic: false });
        closeCreateServerModal();
        await loadServers();
        selectServer(server);
    } catch (err) {
        errEl.textContent = `Could not create: ${err.message}`;
    }
}

function openCreateChannelModal() {
    if (!activeServerId) { alert("Select a server first."); return; }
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
    if (name.length < 1) { errEl.textContent = "Enter a channel name."; return; }
    try {
        await api.post(`/servers/${activeServerId}/channels`, { name, type: 0 });
        closeCreateChannelModal();
        await loadChannels(activeServerId);
    } catch (err) {
        errEl.textContent = `Could not create: ${err.message}`;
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
}

function renderServerRail() {
    serverRailItems.innerHTML = "";
    myServers.forEach((s) => {
        const el = document.createElement("div");
        el.className = "rail-icon" + (s.id === activeServerId ? " active" : "");
        el.title = s.name;
        el.textContent = initials(s.name);
        el.addEventListener("click", () => selectServer(s));
        serverRailItems.appendChild(el);
    });
}

async function selectServer(server) {
    activeServerId = server.id;
    document.getElementById("open-dm-btn").classList.remove("active");
    renderServerRail();

    const nameEl = document.getElementById("server-name-label");
    if (nameEl) nameEl.innerHTML = `${escapeHtml(server.name)} <span class="caret">▾</span>`;

    document.getElementById("server-card-name").textContent = server.name;
    document.getElementById("server-desc").textContent = server.description || "";
    document.getElementById("add-friends-btn").style.display = "inline-flex";
    document.getElementById("invite-friends-panel").style.display = "none";

    await loadServerMembers(server.id);
    await loadChannels(server.id);
}

async function loadServerMembers(serverId) {
    try {
        const members = await api.get(`/servers/${serverId}/members`);
        renderServerMembers(members);
    } catch (err) {
        memberListEl.innerHTML = `<div class="member">Error: ${escapeHtml(err.message)}</div>`;
    }
}

function renderServerMembers(members) {
    memberListEl.innerHTML = "";
    members.forEach((m) => {
        const u = m.user;
        const name = m.nickname || u.displayName || u.username;
        const online = u.status === 1;
        const el = document.createElement("div");
        el.className = "member";
        el.innerHTML = `
            <div class="avatar" data-color="1">${initials(name)}</div>
            <div class="member-info">
                <div class="name">${escapeHtml(name)}</div>
                <div class="sub"><span class="status-dot ${online ? "online" : "offline"}"></span> ${online ? "Online" : "Offline"}</div>
            </div>
        `;
        memberListEl.appendChild(el);
    });
    // Member count is now driven by real data, not a hardcoded number.
    onlineCountEl.textContent = members.length;
    document.getElementById("stat-members").textContent = members.length;
}

async function createServer() {
    const name = (prompt("Server name:") || "").trim();
    if (name.length < 2) return;
    try {
        const server = await api.post("/servers", { name, isPublic: false });
        await loadServers();
        selectServer(server);
    } catch (err) {
        alert(`Could not create server: ${err.message}`);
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
                    btn.textContent = "Invited ✓";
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
            box.style.cssText = "background:#23314a;color:#fff;padding:8px 12px;border-radius:8px;margin-bottom:8px;font-size:13px;";
            box.innerHTML = `<div style="margin-bottom:6px;"><strong>${escapeHtml(inv.creatorName)}</strong> invited you to <strong>${escapeHtml(inv.serverName)}</strong></div>`;

            const accept = document.createElement("button");
            accept.className = "add-friend-submit";
            accept.style.marginRight = "6px";
            accept.textContent = "Accept";
            accept.addEventListener("click", () => acceptServerInvite(inv.id));

            const decline = document.createElement("button");
            decline.className = "friend-action-btn decline";
            decline.textContent = "Decline";
            decline.addEventListener("click", () => declineServerInvite(inv.id));

            box.appendChild(accept);
            box.appendChild(decline);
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

document.querySelectorAll(".channel[data-channel]").forEach((el) => {
    el.addEventListener("click", () => switchChannel(el.dataset.channel));
});

sendBtn.addEventListener("click", sendMessage);
chatInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendMessage();
});

document.getElementById("open-settings-btn").addEventListener("click", () => {
    window.location.href = "html/settings/settings.html";
});

document.getElementById("open-dm-btn").addEventListener("click", () => {
    window.location.href = "html/directmessages/directmessages.html";
});

document.querySelectorAll(".voice-channel-group").forEach((group) => {
    group.querySelector(".channel.voice").addEventListener("click", () => toggleVoiceChannel(group.dataset.voiceChannel));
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

document.getElementById("add-server-btn").addEventListener("click", openCreateServerModal);
document.getElementById("add-friends-btn").addEventListener("click", toggleInviteFriends);
document.getElementById("add-text-channel-btn").addEventListener("click", openCreateChannelModal);

document.getElementById("create-server-submit").addEventListener("click", submitCreateServer);
document.getElementById("create-server-cancel").addEventListener("click", closeCreateServerModal);
document.getElementById("create-server-name").addEventListener("keydown", (e) => { if (e.key === "Enter") submitCreateServer(); });
document.getElementById("create-channel-submit").addEventListener("click", submitCreateChannel);
document.getElementById("create-channel-cancel").addEventListener("click", closeCreateChannelModal);
document.getElementById("create-channel-name").addEventListener("keydown", (e) => { if (e.key === "Enter") submitCreateChannel(); });

renderCurrentUser();
renderDirectMessages();
loadServers();
loadReceivedInvites();
