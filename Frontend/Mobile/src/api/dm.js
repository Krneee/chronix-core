import { api } from "./api";

// Opening a DM always hits POST /dm/conversations, which does a real lookup
// (and, the first time, an insert) to resolve/create the 1:1 conversation —
// that's a full extra network+DB round trip before ChatScreen can even start
// fetching messages, on top of the messages+reactions fetch that follows.
// Channels don't pay this cost since the channelId is already known.
// Caching the resolved id per friend for the lifetime of the app session
// means only the very first time you open a given DM pays for it — every
// later open in the same session skips straight to loading messages.
const conversationIdCache = new Map();

async function openConversation(recipientUserId) {
    const cached = conversationIdCache.get(recipientUserId);
    if (cached) return { id: cached };
    const convo = await api.post("/dm/conversations", { recipientUserId, isGroup: false });
    conversationIdCache.set(recipientUserId, convo.id);
    return convo;
}

export const dmApi = {
    openConversation,
    // All conversations (1:1 and group) the current user is a member of.
    list:             ()                  => api.get("/dm/conversations"),
    createGroup:      (groupName, memberIds) => api.post("/dm/conversations", { isGroup: true, groupName, memberIds }),
    addMember:        (conversationId, userId) => api.post(`/dm/conversations/${conversationId}/members`, { userId }),
    leaveGroup:       (conversationId, userId) => api.delete(`/dm/conversations/${conversationId}/members/${userId}`),
    // Loads a page of a conversation's messages, newest first. Pass `before`
    // (a message id) to page further back into history; defaults to the most
    // recent 20 so opening a chat doesn't pull its entire history.
    messages:         (conversationId, { before, limit = 20 } = {}) => {
        const params = new URLSearchParams();
        if (before != null) params.set("before", before);
        if (limit != null) params.set("limit", limit);
        const qs = params.toString();
        return api.get(`/dm/conversations/${conversationId}/messages${qs ? `?${qs}` : ""}`);
    },
    send:             (conversationId, content, attachments, replyToId) => api.post(`/dm/conversations/${conversationId}/messages`, { content, attachments, replyToId }),
    edit:             (messageId, content) => api.put(`/dm/messages/${messageId}`, { content }),
    remove:           (messageId)         => api.delete(`/dm/messages/${messageId}`),
    // Wipes the whole conversation's message history (for both participants) —
    // also frees up whatever old base64-inlined image attachments are still
    // weighing down this chat's load time (see AttachmentStorage on the backend).
    clear:            (conversationId)    => api.delete(`/dm/conversations/${conversationId}/messages`),
    // Pass `messageIds` (ids of the currently-loaded page) to scope the
    // query to just those messages instead of the conversation's whole history.
    reactions:        (conversationId, messageIds) => {
        const qs = messageIds?.length ? `?messageIds=${messageIds.join(",")}` : "";
        return api.get(`/dm/conversations/${conversationId}/reactions${qs}`);
    },
    addReaction:      (messageId, emoji)  => api.post(`/dm/messages/${messageId}/reactions`, { emoji }),
    removeReaction:   (messageId)         => api.delete(`/dm/messages/${messageId}/reactions`),
};
