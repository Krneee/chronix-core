import { api } from "./api";

export const messagesApi = {
    channel:       (channelId)         => api.get(`/messages/channel/${channelId}`),
    send:          (channelId, content, attachments, replyToId) => api.post("/messages", { channelId, content, attachments, replyToId }),
    edit:          (messageId, content) => api.put(`/messages/${messageId}`, { content }),
    remove:        (messageId)          => api.delete(`/messages/${messageId}`),
    reactions:     (channelId)          => api.get(`/messages/channel/${channelId}/reactions`),
    addReaction:   (messageId, emoji)   => api.post(`/messages/${messageId}/reactions`, { emoji }),
    removeReaction:(messageId)          => api.delete(`/messages/${messageId}/reactions`),
};
