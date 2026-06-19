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

const voiceChannels = {
    lounge: { name: "Lounge", locked: false, participants: [{ name: "Lena", color: 2 }, { name: "DevJonas", color: 3 }] },
    gaming: { name: "Gaming", locked: false, participants: [{ name: "Chris", color: 3 }] },
    meeting: { name: "Meeting", locked: true, participants: [] },
};

let activeVoiceChannel = null;
let isMuted = false;
let isDeafened = false;

const members = [
    { name: "Lena", color: 2, status: "away", sub: "Typing...", crown: true },
    { name: "DevJonas", color: 3, status: "online", sub: "Online" },
    { name: "TechSarah", color: 5, status: "away", sub: "In a meeting" },
    { name: "Alex", color: 4, status: "online", sub: "Online" },
    { name: "Mia", color: 6, status: "online", sub: "Online" },
    { name: "Chris", color: 3, status: "online", sub: "Online" },
];

const messagesEl = document.getElementById("chat-messages");
const chatTitleEl = document.getElementById("chat-title");
const chatSubtitleEl = document.getElementById("chat-subtitle");
const chatInputEl = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const memberListEl = document.getElementById("member-list");
const onlineCountEl = document.getElementById("online-count");
const dmListEl = document.getElementById("dm-list");

let activeChannel = "general";

function initials(name) {
    return name.slice(0, 1).toUpperCase();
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

function renderMembers() {
    memberListEl.innerHTML = "";
    members.forEach((m) => {
        const el = document.createElement("div");
        el.className = "member";
        el.innerHTML = `
            <div class="avatar" data-color="${m.color}">${initials(m.name)}</div>
            <div class="member-info">
                <div class="name">${m.name} ${m.crown ? "👑" : ""}</div>
                <div class="sub"><span class="status-dot ${m.status}"></span> ${m.sub}</div>
            </div>
        `;
        memberListEl.appendChild(el);
    });
    onlineCountEl.textContent = members.length;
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

function renderVoiceChannels() {
    document.querySelectorAll(".voice-channel-group").forEach((group) => {
        const id = group.dataset.voiceChannel;
        const channel = voiceChannels[id];
        const channelEl = group.querySelector(".channel.voice");
        const participantsEl = group.querySelector(".voice-participants");

        channelEl.classList.toggle("connected", activeVoiceChannel === id);

        participantsEl.innerHTML = "";
        channel.participants.forEach((p) => {
            const row = document.createElement("div");
            row.className = "voice-participant";
            row.innerHTML = `<div class="avatar" data-color="${p.color}">${initials(p.name)}</div><span>${p.name}</span>`;
            participantsEl.appendChild(row);
        });
    });
}

function renderVoiceCallGrid(channel) {
    const grid = document.getElementById("voice-call-grid");
    grid.innerHTML = "";
    channel.participants.forEach((p) => {
        const tile = document.createElement("div");
        tile.className = "voice-call-tile";
        tile.innerHTML = `
            <div class="avatar" data-color="${p.color}">${initials(p.name)}</div>
            <div class="name">${p.name}</div>
            <div class="voice-tile-status">${p.self ? "You" : "Speaking..."}</div>
        `;
        grid.appendChild(tile);
    });
}

function showVoiceCallArea(channel) {
    document.querySelector(".chat-area").style.display = "none";
    document.getElementById("voice-call-area").classList.add("active");
    document.getElementById("voice-call-title").textContent = `🔊 ${channel.name}`;
    renderVoiceCallGrid(channel);
}

function hideVoiceCallArea() {
    document.getElementById("voice-call-area").classList.remove("active");
    document.querySelector(".chat-area").style.display = "flex";
}

function joinVoiceChannel(id) {
    const channel = voiceChannels[id];
    if (!channel || channel.locked) return;

    if (activeVoiceChannel) leaveVoiceChannel(false);

    activeVoiceChannel = id;
    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    const name = user ? (user.displayName || user.username) : "You";
    channel.participants.push({ name, color: 1, self: true });

    document.getElementById("voice-status-channel").textContent = channel.name;
    document.getElementById("voice-status-bar").classList.add("active");
    showVoiceCallArea(channel);
    renderVoiceChannels();
}

function leaveVoiceChannel(hideStatusBar = true) {
    if (!activeVoiceChannel) return;

    voiceChannels[activeVoiceChannel].participants = voiceChannels[activeVoiceChannel].participants.filter((p) => !p.self);
    activeVoiceChannel = null;

    if (hideStatusBar) {
        document.getElementById("voice-status-bar").classList.remove("active");
        hideVoiceCallArea();
    }
    renderVoiceChannels();
}

function toggleVoiceChannel(id) {
    if (activeVoiceChannel === id) {
        leaveVoiceChannel();
    } else {
        joinVoiceChannel(id);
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

function sendMessage() {
    const text = chatInputEl.value.trim();
    if (!text) return;
    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (!channels[activeChannel]) channels[activeChannel] = [];
    channels[activeChannel].push({
        author: user ? (user.displayName || user.username) : "You",
        color: 1,
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
        html: text,
    });
    chatInputEl.value = "";
    renderMessages(activeChannel);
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
    isMuted = !isMuted;
    e.currentTarget.classList.toggle("active", isMuted);
});

document.getElementById("voice-deafen-btn").addEventListener("click", (e) => {
    isDeafened = !isDeafened;
    e.currentTarget.classList.toggle("active", isDeafened);
});

document.getElementById("voice-disconnect-btn").addEventListener("click", () => leaveVoiceChannel());

renderCurrentUser();
renderVoiceChannels();
renderMembers();
renderDirectMessages();
renderMessages(activeChannel);
