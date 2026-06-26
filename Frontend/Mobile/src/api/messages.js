import { api } from "./api";

export const messagesApi = {
    channel: (channelId) => api.get(`/messages/channel/${channelId}`),
    send: (channelId, content) => api.post("/messages", { channelId, content }),
    // Edit own message content. Backend rejects this if you're not the author.
    edit: (messageId, content) => api.put(`/messages/${messageId}`, { content }),
    // Delete own message. Backend rejects this if you're not the author.
    remove: (messageId) => api.delete(`/messages/${messageId}`),
};
