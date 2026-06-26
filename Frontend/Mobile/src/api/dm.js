import { api } from "./api";

export const dmApi = {
    openConversation: (recipientUserId) => api.post("/dm/conversations", { recipientUserId, isGroup: false }),
    messages: (conversationId) => api.get(`/dm/conversations/${conversationId}/messages`),
    send: (conversationId, content) => api.post(`/dm/conversations/${conversationId}/messages`, { content }),
    // Edit own DM. Backend rejects this if you're not the author.
    edit: (messageId, content) => api.put(`/dm/messages/${messageId}`, { content }),
    // Delete own DM. Backend rejects this if you're not the author.
    remove: (messageId) => api.delete(`/dm/messages/${messageId}`),
};
