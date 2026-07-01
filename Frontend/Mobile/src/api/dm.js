import { api } from "./api";

export const dmApi = {
    openConversation: (recipientUserId)  => api.post("/dm/conversations", { recipientUserId, isGroup: false }),
    messages:         (conversationId)   => api.get(`/dm/conversations/${conversationId}/messages`),
    send:             (conversationId, content, attachments) => api.post(`/dm/conversations/${conversationId}/messages`, { content, attachments }),
    edit:             (messageId, content) => api.put(`/dm/messages/${messageId}`, { content }),
    remove:           (messageId)         => api.delete(`/dm/messages/${messageId}`),
    reactions:        (conversationId)    => api.get(`/dm/conversations/${conversationId}/reactions`),
    addReaction:      (messageId, emoji)  => api.post(`/dm/messages/${messageId}/reactions`, { emoji }),
    removeReaction:   (messageId)         => api.delete(`/dm/messages/${messageId}/reactions`),
};
