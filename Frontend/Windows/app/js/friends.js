const storedUser = JSON.parse(localStorage.getItem("chronix_user") || "null");
const CURRENT_USER_ID = storedUser ? storedUser.id : 1;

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

async function loadFriends() {
    try {
        const friends = await api.get(`/friendships/${CURRENT_USER_ID}/friends`);
        friendsList.innerHTML = "";

        if (!friends.length) {
            friendsList.innerHTML = '<div class="friends-empty">No friends added yet.</div>';
            return;
        }

        friends.forEach((f) => {
            const row = document.createElement("div");
            row.className = "friend-row";
            row.innerHTML = `
                <div class="avatar" data-color="1">${(f.displayName || f.username || "?").slice(0, 1).toUpperCase()}</div>
                <div class="name">${f.displayName || f.username}</div>
                <div class="sub">${f.status === 1 ? "Online" : "Offline"}</div>
            `;
            friendsList.appendChild(row);
        });
    } catch (err) {
        friendsList.innerHTML = `<div class="friends-empty">Error loading: ${err.message}</div>`;
    }
}

async function loadPendingRequests() {
    try {
        const pending = await api.get(`/friendships/${CURRENT_USER_ID}/pending`);
        pendingList.innerHTML = "";

        if (!pending.length) {
            pendingList.innerHTML = '<div class="friends-empty">No pending requests.</div>';
            return;
        }

        pending.forEach((p) => {
            const row = document.createElement("div");
            row.className = "friend-row";
            row.innerHTML = `
                <div class="avatar" data-color="2">${(p.displayName || p.username || "?").slice(0, 1).toUpperCase()}</div>
                <div class="name">${p.displayName || p.username}</div>
                <div class="friend-row-actions">
                    <button class="friend-action-btn accept" data-id="${p.id}" title="Accept">✓</button>
                    <button class="friend-action-btn decline" data-id="${p.id}" title="Decline">✕</button>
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

async function respondToRequest(id, action) {
    try {
        if (action === "accept") {
            await api.patch(`/friendships/${id}/accept`, { userId: CURRENT_USER_ID });
        } else {
            await api.delete(`/friendships/${id}`, { userId: CURRENT_USER_ID });
        }
        loadPendingRequests();
        loadFriends();
    } catch (err) {
        alert(`Action failed: ${err.message}`);
    }
}

async function sendFriendRequest() {
    const receiverId = parseInt(addFriendInput.value, 10);
    if (!receiverId) {
        addFriendStatus.textContent = "Please enter a valid user ID.";
        return;
    }

    try {
        await api.post("/friendships", { senderId: CURRENT_USER_ID, receiverId });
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
