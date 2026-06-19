const servers = [
    { name: "Phoenix Hub", color: "#27293a", icon: "⬡" },
    { name: "Gaming Server", color: "#2f3142", icon: "🎮" },
    { name: "Dev Server", color: "#7a3b3b", icon: "</>" },
    { name: "Book Club", color: "#7a5a2e", icon: "📖" },
    { name: "Nature Hub", color: "#2e6b4f", icon: "🍃" },
];

const conversations = {};
let friends = [];
let activeFriendId = null;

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

function renderCurrentUser() {
    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (!user) return;

    const displayName = user.displayName || user.username;
    document.querySelectorAll(".profile .avatar").forEach((el) => {
        el.textContent = initials(displayName);
    });

    const profileNameEl = document.querySelector(".profile-name");
    if (profileNameEl) profileNameEl.innerHTML = `${displayName} <span class="caret">▾</span>`;
}

function renderServerBar() {
    serverListEl.innerHTML = "";
    servers.forEach((s) => {
        const el = document.createElement("div");
        el.className = "dm-item";
        el.title = s.name;
        el.innerHTML = `
            <div class="avatar" data-color="1" style="background:${s.color}">${s.icon}</div>
            <div class="dm-info"><div class="name">${s.name}</div></div>
        `;
        el.addEventListener("click", () => {
            window.location.href = "../../index.html";
        });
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

function renderConversation() {
    messagesEl.innerHTML = "";
    const messages = conversations[activeFriendId] || [];
    messages.forEach((msg) => {
        const el = document.createElement("div");
        el.className = "message";
        el.innerHTML = `
            <div class="avatar" data-color="${msg.color}">${initials(msg.author)}</div>
            <div class="message-content">
                <div class="message-header">
                    <span class="author">${msg.author}</span>
                    <span class="time">${msg.time}</span>
                </div>
                <div class="text">${msg.html}</div>
            </div>
        `;
        messagesEl.appendChild(el);
    });
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

function selectFriend(friendId) {
    activeFriendId = friendId;
    const friend = friends.find((f) => f.friend.id === friendId);
    if (!friend) return;

    const name = friend.friend.displayName || friend.friend.username;

    if (!conversations[friendId]) {
        conversations[friendId] = [
            { author: name, color: 2, time: "", html: `This is the beginning of your direct message history with <strong>${name}</strong>.` },
        ];
    }

    chatTitleEl.textContent = name;
    chatSubtitleEl.textContent = friend.friend.status === 1 ? "Online" : "Offline";
    renderFriendRail();
    renderConversation();
}

function sendMessage() {
    const text = chatInputEl.value.trim();
    if (!text || !activeFriendId) return;

    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    if (!conversations[activeFriendId]) conversations[activeFriendId] = [];
    conversations[activeFriendId].push({
        author: user ? (user.displayName || user.username) : "You",
        color: 1,
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
        html: text,
    });
    chatInputEl.value = "";
    renderConversation();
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

    if (!friends.length) {
        chatTitleEl.textContent = "No friends yet";
        chatSubtitleEl.textContent = "Add a friend to start a conversation.";
        renderFriendRail();
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const requestedId = parseInt(params.get("friendId"), 10);
    const initialFriend = friends.find((f) => f.friend.id === requestedId) || friends[0];
    selectFriend(initialFriend.friend.id);
}

sendBtn.addEventListener("click", sendMessage);
chatInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendMessage();
});

document.getElementById("home-link").addEventListener("click", () => {
    window.location.href = "../../index.html";
});

init();
