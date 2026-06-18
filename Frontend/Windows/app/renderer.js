const channels = {
    allgemein: [
        { author: "Chatter Bot", time: "09:15", text: "Willkommen auf unserem Server! 👋" },
        { author: "Lena", time: "09:32", text: "Hi zusammen! Ich bin neu hier 🙂" },
        { author: "MaxMustermann", time: "09:34", text: "Willkommen @Lena! Viel Spaß in der Community!" },
    ],
    ankuendigungen: [
        { author: "Chatter Bot", time: "08:00", text: "Heute ab 18 Uhr: Community-Update." },
    ],
    projekte: [
        { author: "DevJonas", time: "10:12", text: "Neues Projekt-Board ist online." },
    ],
    design: [],
    feedback: [],
    support: [],
};

const members = ["Lena", "DevJonas", "TechSarah", "Alex", "Mia", "Chris"];

const messagesEl = document.getElementById("chat-messages");
const chatTitleEl = document.getElementById("chat-title");
const chatInputEl = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const memberListEl = document.getElementById("member-list");
const onlineCountEl = document.getElementById("online-count");

let activeChannel = "allgemein";

function initials(name) {
    return name.slice(0, 1).toUpperCase();
}

function renderMessages(channel) {
    messagesEl.innerHTML = "";
    (channels[channel] || []).forEach((msg) => {
        const el = document.createElement("div");
        el.className = "message";
        el.innerHTML = `
            <div class="avatar">${initials(msg.author)}</div>
            <div class="message-content">
                <div class="message-header">
                    <span class="author">${msg.author}</span>
                    <span class="time">${msg.time}</span>
                </div>
                <div class="text">${msg.text}</div>
            </div>
        `;
        messagesEl.appendChild(el);
    });
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderMembers() {
    memberListEl.innerHTML = "";
    members.forEach((name) => {
        const el = document.createElement("div");
        el.className = "member";
        el.innerHTML = `<div class="avatar">${initials(name)}</div><span class="name">${name}</span>`;
        memberListEl.appendChild(el);
    });
    onlineCountEl.textContent = members.length;
}

function switchChannel(channel) {
    activeChannel = channel;
    document.querySelectorAll(".channel[data-channel]").forEach((el) => {
        el.classList.toggle("active", el.dataset.channel === channel);
    });
    chatTitleEl.textContent = `# ${channel}`;
    chatInputEl.placeholder = `Nachricht an #${channel}`;
    renderMessages(channel);
}

function sendMessage() {
    const text = chatInputEl.value.trim();
    if (!text) return;
    if (!channels[activeChannel]) channels[activeChannel] = [];
    channels[activeChannel].push({
        author: "MaxMustermann",
        time: new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }),
        text,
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

renderMembers();
renderMessages(activeChannel);