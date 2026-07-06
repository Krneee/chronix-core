jest.mock("./api", () => ({
    api: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
        delete: jest.fn(),
    },
}));

import { api } from "./api";
import { dmApi } from "./dm";

describe("dmApi", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe("openConversation", () => {
        test("resolves a 1:1 conversation via POST and caches the id per recipient", async () => {
            api.post.mockResolvedValueOnce({ id: 42 });

            const first = await dmApi.openConversation(7);
            expect(first).toEqual({ id: 42 });
            expect(api.post).toHaveBeenCalledWith("/dm/conversations", { recipientUserId: 7, isGroup: false });

            const second = await dmApi.openConversation(7);
            expect(second).toEqual({ id: 42 });
            // Second call for the same recipient must skip the network round trip.
            expect(api.post).toHaveBeenCalledTimes(1);
        });

        test("resolves different recipients independently", async () => {
            api.post.mockResolvedValueOnce({ id: 1 }).mockResolvedValueOnce({ id: 2 });

            await dmApi.openConversation(101);
            await dmApi.openConversation(202);

            expect(api.post).toHaveBeenCalledTimes(2);
            expect(api.post).toHaveBeenNthCalledWith(1, "/dm/conversations", { recipientUserId: 101, isGroup: false });
            expect(api.post).toHaveBeenNthCalledWith(2, "/dm/conversations", { recipientUserId: 202, isGroup: false });
        });
    });

    test("createGroup posts isGroup:true with the group name and member ids", async () => {
        api.post.mockResolvedValueOnce({ id: 9, isGroup: true });

        const result = await dmApi.createGroup("Weekend Trip", [1, 2, 3]);

        expect(api.post).toHaveBeenCalledWith("/dm/conversations", {
            isGroup: true,
            groupName: "Weekend Trip",
            memberIds: [1, 2, 3],
        });
        expect(result).toEqual({ id: 9, isGroup: true });
    });

    test("addMember posts to the conversation's members endpoint", async () => {
        await dmApi.addMember(9, 5);
        expect(api.post).toHaveBeenCalledWith("/dm/conversations/9/members", { userId: 5 });
    });

    test("leaveGroup deletes the caller's own membership", async () => {
        await dmApi.leaveGroup(9, 5);
        expect(api.delete).toHaveBeenCalledWith("/dm/conversations/9/members/5");
    });

    test("list fetches all conversations for the current user", async () => {
        await dmApi.list();
        expect(api.get).toHaveBeenCalledWith("/dm/conversations");
    });

    test("send posts content, attachments and replyToId to the conversation", async () => {
        await dmApi.send(9, "hi", [{ fileName: "a.png" }], 3);
        expect(api.post).toHaveBeenCalledWith("/dm/conversations/9/messages", {
            content: "hi",
            attachments: [{ fileName: "a.png" }],
            replyToId: 3,
        });
    });

    test("clear deletes the whole conversation's message history", async () => {
        await dmApi.clear(9);
        expect(api.delete).toHaveBeenCalledWith("/dm/conversations/9/messages");
    });
});
