import { api } from "./api";

export const dmApi = {
    openConversation: (recipientUserId) => api.post("/dm/conversations", { recipientUserId, isGroup: false }),
    messages: (conversationId) => api.get(`/dm/conversations/${conversationId}/messages`),
    send: (conversationId, content) => api.post(`/dm/conversations/${conversationId}/messages`, { content }),
};
