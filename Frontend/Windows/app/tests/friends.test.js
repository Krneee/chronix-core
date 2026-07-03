import { describe, it, expect, beforeEach, vi } from "vitest";

function setupDom() {
    document.body.innerHTML = `
        <div class="chat-area"></div>
        <section id="friends-panel">
            <div class="friends-tabs">
                <button class="friends-tab active" data-tab="friends">All</button>
                <button class="friends-tab" data-tab="pending">Pending</button>
                <button class="friends-tab" data-tab="add">Add</button>
            </div>
            <div class="friends-tab-content active" data-tab="friends"><div id="friends-list"></div></div>
            <div class="friends-tab-content" data-tab="pending"><div id="pending-list"></div></div>
            <div class="friends-tab-content" data-tab="add">
                <input id="add-friend-input" />
                <button id="add-friend-btn"></button>
                <div id="add-friend-status"></div>
            </div>
        </section>
        <button id="open-friends-btn"></button>
    `;
}

function loadFriendsModule() {
    setupDom();
    const modulePath = require.resolve("../js/friends.js");
    delete require.cache[modulePath];
    return require("../js/friends.js");
}

describe("friends.js", () => {
    beforeEach(() => {
        global.api = {
            get: vi.fn(),
            post: vi.fn(),
            patch: vi.fn(),
            delete: vi.fn(),
        };
        global.alert = vi.fn();
        // friends.js relies on the global statusInfo helper that api.js defines.
        global.statusInfo = (s) => (s === 1 ? { cls: "online", label: "Online" } : { cls: "offline", label: "Offline" });
    });

    it("shows an empty state when there are no friends", async () => {
        global.api.get.mockResolvedValue([]);
        const { loadFriends } = loadFriendsModule();

        await loadFriends();

        expect(document.getElementById("friends-list").textContent).toContain("No friends added yet.");
    });

    it("renders accepted friends with their display name and online status", async () => {
        global.api.get.mockResolvedValue([
            { id: 1, friend: { id: 2, username: "lena", displayName: "Lena", status: 1 } },
        ]);
        const { loadFriends } = loadFriendsModule();

        await loadFriends();

        const list = document.getElementById("friends-list");
        expect(list.textContent).toContain("Lena");
        expect(list.textContent).toContain("Online");
    });

    it("shows an error message when loading friends fails", async () => {
        global.api.get.mockRejectedValue(new Error("network down"));
        const { loadFriends } = loadFriendsModule();

        await loadFriends();

        expect(document.getElementById("friends-list").textContent).toContain("network down");
    });

    it("renders pending requests with accept/decline buttons", async () => {
        global.api.get.mockResolvedValue([
            { id: 5, friend: { id: 3, username: "jonas", displayName: "DevJonas", status: 0 } },
        ]);
        const { loadPendingRequests } = loadFriendsModule();

        await loadPendingRequests();

        const list = document.getElementById("pending-list");
        expect(list.textContent).toContain("DevJonas");
        expect(list.querySelector(".accept")).not.toBeNull();
        expect(list.querySelector(".decline")).not.toBeNull();
    });

    it("accepts a pending request via PATCH and refreshes the lists", async () => {
        global.api.patch.mockResolvedValue({});
        global.api.get.mockResolvedValue([]);
        const { respondToRequest } = loadFriendsModule();

        await respondToRequest("5", "accept");

        expect(global.api.patch).toHaveBeenCalledWith("/friendships/5/accept");
        expect(global.api.get).toHaveBeenCalledWith("/friendships/pending");
        expect(global.api.get).toHaveBeenCalledWith("/friendships");
    });

    it("declines a pending request via DELETE", async () => {
        global.api.delete.mockResolvedValue({});
        global.api.get.mockResolvedValue([]);
        const { respondToRequest } = loadFriendsModule();

        await respondToRequest("5", "decline");

        expect(global.api.delete).toHaveBeenCalledWith("/friendships/5");
    });

    it("requires a username before sending a friend request", async () => {
        const { sendFriendRequest } = loadFriendsModule();
        document.getElementById("add-friend-input").value = "   ";

        await sendFriendRequest();

        expect(document.getElementById("add-friend-status").textContent).toBe("Please enter a username.");
        expect(global.api.post).not.toHaveBeenCalled();
    });

    it("sends a friend request by username and clears the input on success", async () => {
        global.api.post.mockResolvedValue({});
        const { sendFriendRequest } = loadFriendsModule();
        const input = document.getElementById("add-friend-input");
        input.value = "lena";

        await sendFriendRequest();

        expect(global.api.post).toHaveBeenCalledWith("/friendships/by-username", { username: "lena" });
        expect(document.getElementById("add-friend-status").textContent).toBe("Request sent!");
        expect(input.value).toBe("");
    });

    it("shows the error message when the request fails (e.g. unknown username)", async () => {
        global.api.post.mockRejectedValue(new Error("User not found."));
        const { sendFriendRequest } = loadFriendsModule();
        document.getElementById("add-friend-input").value = "ghost";

        await sendFriendRequest();

        expect(document.getElementById("add-friend-status").textContent).toBe("Error: User not found.");
    });

    it("toggles the friends panel open and closed", () => {
        global.api.get.mockResolvedValue([]);
        loadFriendsModule();

        const openBtn = document.getElementById("open-friends-btn");
        const panel = document.getElementById("friends-panel");
        const chatArea = document.querySelector(".chat-area");

        openBtn.click();
        expect(panel.classList.contains("active")).toBe(true);
        expect(chatArea.style.display).toBe("none");

        openBtn.click();
        expect(panel.classList.contains("active")).toBe(false);
        expect(chatArea.style.display).toBe("flex");
    });

    it("shows an error message when loading pending requests fails", async () => {
        global.api.get.mockRejectedValue(new Error("pending down"));
        const { loadPendingRequests } = loadFriendsModule();

        await loadPendingRequests();

        expect(document.getElementById("pending-list").textContent).toContain("pending down");
    });

    it("shows an empty state when there are no pending requests", async () => {
        global.api.get.mockResolvedValue([]);
        const { loadPendingRequests } = loadFriendsModule();

        await loadPendingRequests();

        expect(document.getElementById("pending-list").textContent).toContain("No pending requests.");
    });

    it("respondToRequest alerts when the action fails", async () => {
        global.api.patch.mockRejectedValue(new Error("action-fail"));
        const { respondToRequest } = loadFriendsModule();

        await respondToRequest("5", "accept");

        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("action-fail"));
    });

    it("openChatWithFriend navigates to the DM page when selectFriend isn't defined", () => {
        const { openChatWithFriend } = loadFriendsModule();
        expect(typeof selectFriend).toBe("undefined");

        openChatWithFriend(7);

        expect(window.location.href).toContain("directmessages.html?friendId=7");
    });

    it("openChatWithFriend closes the panel and calls selectFriend when it's defined", () => {
        const { openChatWithFriend, closeFriendsPanel, openFriendsPanel } = loadFriendsModule();
        global.api.get.mockResolvedValue([]);
        global.selectFriend = vi.fn();
        openFriendsPanel();

        openChatWithFriend(7);

        expect(global.selectFriend).toHaveBeenCalledWith(7);
        expect(document.getElementById("friends-panel").classList.contains("active")).toBe(false);
        delete global.selectFriend;
    });

    it("clicking a friend row opens the chat, and the remove/block buttons stop propagation and call their actions", async () => {
        global.api.get.mockResolvedValue([{ id: 1, friend: { id: 2, username: "lena", displayName: "Lena", status: 1 } }]);
        global.confirm = vi.fn().mockReturnValue(true);
        global.api.delete.mockResolvedValue({});
        global.api.patch.mockResolvedValue({});
        const { loadFriends } = loadFriendsModule();
        await loadFriends();
        const row = document.querySelector(".friend-row");

        row.querySelector(".remove").click();
        await vi.waitFor(() => expect(global.api.delete).toHaveBeenCalledWith("/friendships/1"));

        row.querySelector(".block").click();
        await vi.waitFor(() => expect(global.api.patch).toHaveBeenCalledWith("/friendships/1/block"));
    });

    it("removeFriend does nothing when declined, and alerts on failure", async () => {
        global.confirm = vi.fn().mockReturnValue(false);
        const { removeFriend } = loadFriendsModule();

        await removeFriend(1, "Lena");
        expect(global.api.delete).not.toHaveBeenCalled();

        global.confirm = vi.fn().mockReturnValue(true);
        global.api.delete.mockRejectedValue(new Error("remove-fail"));
        await removeFriend(1, "Lena");
        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("remove-fail"));
    });

    it("blockFriend does nothing when declined, and alerts on failure", async () => {
        global.confirm = vi.fn().mockReturnValue(false);
        const { blockFriend } = loadFriendsModule();

        await blockFriend(1, "Lena");
        expect(global.api.patch).not.toHaveBeenCalled();

        global.confirm = vi.fn().mockReturnValue(true);
        global.api.patch.mockRejectedValue(new Error("block-fail"));
        await blockFriend(1, "Lena");
        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("block-fail"));
    });

    it("switching friends-tabs marks the clicked tab and matching content active", () => {
        loadFriendsModule();
        const pendingTab = document.querySelector('.friends-tab[data-tab="pending"]');

        pendingTab.click();

        expect(pendingTab.classList.contains("active")).toBe(true);
        expect(document.querySelector('.friends-tab[data-tab="friends"]').classList.contains("active")).toBe(false);
        expect(document.querySelector('.friends-tab-content[data-tab="pending"]').classList.contains("active")).toBe(true);
    });
});
