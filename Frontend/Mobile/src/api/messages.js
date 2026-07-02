import { api } from "./api";

export const messagesApi = {
    channel:       (channelId)         => api.get(`/messages/channel/${channelId}`),
    send:          (channelId, content, attachments, replyToId) => api.post("/messages", { channelId, content, attachments, replyToId }),
    edit:          (messageId, content) => api.put(`/messages/${messageId}`, { content }),
    remove:        (messageId)          => api.delete(`/messages/${messageId}`),
    // Wipes the whole channel's message history for every member — requires
    // the delete_messages permission on the backend. Also frees up whatever
    // old base64-inlined image attachments are still weighing down this
    // channel's load time (see AttachmentStorage on the backend).
    clear:         (channelId)          => api.delete(`/messages/channel/${channelId}`),
    reactions:     (channelId)          => api.get(`/messages/channel/${channelId}/reactions`),
    addReaction:   (messageId, emoji)   => api.post(`/messages/${messageId}/reactions`, { emoji }),
    removeReaction:(messageId)          => api.delete(`/messages/${messageId}/reactions`),
};
