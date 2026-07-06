function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function t(key, vars) {
    return window.ChronixI18n ? ChronixI18n.t(key, vars) : key;
}

const chatArea = document.querySelector(".chat-area");
const friendsPanel = document.getElementById("friends-panel");
const friendsList = document.getElementById("friends-list");
const pendingList = document.getElementById("pending-list");
const addFriendInput = document.getElementById("add-friend-input");
const addFriendBtn = document.getElementById("add-friend-btn");
const addFriendStatus = document.getElementById("add-friend-status");

function openFriendsPanel() {
    chatArea.style.display = "none";
    friendsPanel.classList.add("active");
    loadFriends();
    loadPendingRequests();
}

function closeFriendsPanel() {
    friendsPanel.classList.remove("active");
    chatArea.style.display = "flex";
}

// Open the 1:1 chat with a friend. On the DM page (where directmessages.js
// defines selectFriend) we just swap the friends panel for the conversation;
// from anywhere else we navigate to the DM page focused on that friend.
function openChatWithFriend(friendId) {
    if (typeof selectFriend === "function") {
        closeFriendsPanel();
        selectFriend(friendId);
    } else {
        window.location.href = `html/directmessages/directmessages.html?friendId=${friendId}`;
    }
}

async function loadFriends() {
    try {
        const friends = await api.get("/friendships");
        friendsList.innerHTML = "";

        if (!friends.length) {
            friendsList.innerHTML = '<div class="friends-empty">No friends added yet.</div>';
            return;
        }

        friends.forEach((f) => {
            const name = f.friend.displayName || f.friend.username || "?";
            const row = document.createElement("div");
            row.className = "friend-row";
            row.dataset.userId = f.friend.id;
            row.style.cursor = "pointer";
            row.title = "Open chat";
            row.innerHTML = `
                <div class="avatar" data-color="1">${name.slice(0, 1).toUpperCase()}</div>
                <div class="name">${escapeHtml(name)}</div>
                <div class="sub"><span class="status-dot ${statusInfo(f.friend.status).cls}"></span> ${statusInfo(f.friend.status).label}</div>
                <div class="friend-row-actions">
                    <button class="friend-action-btn remove" title="${t("friends.remove")}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg></button>
                    <button class="friend-action-btn block" title="${t("friends.block")}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="18" y1="8" x2="23" y2="13"/><line x1="23" y1="8" x2="18" y2="13"/></svg></button>
                </div>
            `;
            row.addEventListener("click", () => openChatWithFriend(f.friend.id));
            row.querySelector(".remove").addEventListener("click", (e) => {
                e.stopPropagation();
                removeFriend(f.id, name);
            });
            row.querySelector(".block").addEventListener("click", (e) => {
                e.stopPropagation();
                blockFriend(f.id, name);
            });
            friendsList.appendChild(row);
        });
    } catch (err) {
        friendsList.innerHTML = `<div class="friends-empty">Error loading: ${err.message}</div>`;
    }
}

async function loadPendingRequests() {
    try {
        const pending = await api.get("/friendships/pending");
        pendingList.innerHTML = "";

        if (!pending.length) {
            pendingList.innerHTML = '<div class="friends-empty">No pending requests.</div>';
            return;
        }

        pending.forEach((p) => {
            const pName = p.friend.displayName || p.friend.username || "?";
            const row = document.createElement("div");
            row.className = "friend-row";
            row.innerHTML = `
                <div class="avatar" data-color="2">${pName.slice(0, 1).toUpperCase()}</div>
                <div class="name">${escapeHtml(pName)}</div>
                <div class="friend-row-actions">
                    <button class="friend-action-btn accept" data-id="${p.id}" title="${t("action.accept")}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg></button>
                    <button class="friend-action-btn decline" data-id="${p.id}" title="${t("action.decline")}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button>
                </div>
            `;
            pendingList.appendChild(row);
        });

        pendingList.querySelectorAll(".accept").forEach((btn) => {
            btn.addEventListener("click", () => respondToRequest(btn.dataset.id, "accept"));
        });
        pendingList.querySelectorAll(".decline").forEach((btn) => {
            btn.addEventListener("click", () => respondToRequest(btn.dataset.id, "decline"));
        });
    } catch (err) {
        pendingList.innerHTML = `<div class="friends-empty">Error loading: ${err.message}</div>`;
    }
}

async function removeFriend(friendshipId, name) {
    if (!confirm(`"${name}" wirklich aus der Freundesliste entfernen?`)) return;
    try {
        await api.delete(`/friendships/${friendshipId}`);
        await loadFriends();
    } catch (err) {
        alert(`Konnte Freund nicht entfernen: ${err.message}`);
    }
}

async function blockFriend(friendshipId, name) {
    if (!confirm(`"${name}" wirklich blockieren? Ihr seid danach keine Freunde mehr und die Person kann dir keine Anfragen mehr senden.`)) return;
    try {
        await api.patch(`/friendships/${friendshipId}/block`);
        await loadFriends();
    } catch (err) {
        alert(`Konnte Nutzer nicht blockieren: ${err.message}`);
    }
}

async function respondToRequest(id, action) {
    try {
        if (action === "accept") {
            await api.patch(`/friendships/${id}/accept`);
        } else {
            await api.delete(`/friendships/${id}`);
        }
        loadPendingRequests();
        loadFriends();
    } catch (err) {
        alert(`Action failed: ${err.message}`);
    }
}

async function sendFriendRequest() {
    const username = addFriendInput.value.trim();
    if (!username) {
        addFriendStatus.textContent = "Please enter a username.";
        return;
    }

    try {
        await api.post("/friendships/by-username", { username });
        addFriendStatus.textContent = "Request sent!";
        addFriendInput.value = "";
    } catch (err) {
        addFriendStatus.textContent = `Error: ${err.message}`;
    }
}

document.querySelectorAll(".friends-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
        document.querySelectorAll(".friends-tab").forEach((t) => t.classList.toggle("active", t === tab));
        document.querySelectorAll(".friends-tab-content").forEach((c) => {
            c.classList.toggle("active", c.dataset.tab === tab.dataset.tab);
        });
    });
});

document.getElementById("open-friends-btn").addEventListener("click", () => {
    if (friendsPanel.classList.contains("active")) {
        closeFriendsPanel();
    } else {
        openFriendsPanel();
    }
});

addFriendBtn.addEventListener("click", sendFriendRequest);

if (typeof module !== "undefined" && module.exports) {
    module.exports = { openFriendsPanel, closeFriendsPanel, openChatWithFriend, loadFriends, loadPendingRequests, respondToRequest, sendFriendRequest, removeFriend, blockFriend };
}
