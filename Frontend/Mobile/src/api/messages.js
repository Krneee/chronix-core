import { api } from "./api";

export const messagesApi = {
    // Loads a page of a channel's messages, newest first. Pass `before` (a
    // message id) to page further back into history; defaults to the most
    // recent 20 so opening a chat doesn't pull its entire history.
    channel:       (channelId, { before, limit = 20 } = {}) => {
        const params = new URLSearchParams();
        if (before != null) params.set("before", before);
        if (limit != null) params.set("limit", limit);
        const qs = params.toString();
        return api.get(`/messages/channel/${channelId}${qs ? `?${qs}` : ""}`);
    },
    send:          (channelId, content, attachments, replyToId) => api.post("/messages", { channelId, content, attachments, replyToId }),
    edit:          (messageId, content) => api.put(`/messages/${messageId}`, { content }),
    remove:        (messageId)          => api.delete(`/messages/${messageId}`),
    // Wipes the whole channel's message history for every member — requires
    // the delete_messages permission on the backend. Also frees up whatever
    // old base64-inlined image attachments are still weighing down this
    // channel's load time (see AttachmentStorage on the backend).
    clear:         (channelId)          => api.delete(`/messages/channel/${channelId}`),
    // Pass `messageIds` (ids of the currently-loaded page) to scope the
    // query to just those messages instead of the channel's whole history.
    reactions:     (channelId, messageIds) => {
        const qs = messageIds?.length ? `?messageIds=${messageIds.join(",")}` : "";
        return api.get(`/messages/channel/${channelId}/reactions${qs}`);
    },
    addReaction:   (messageId, emoji)   => api.post(`/messages/${messageId}/reactions`, { emoji }),
    removeReaction:(messageId)          => api.delete(`/messages/${messageId}/reactions`),
};
