import { api } from "./api";

export const messagesApi = {
    channel: (channelId) => api.get(`/messages/channel/${channelId}`),
    send: (channelId, content) => api.post("/messages", { channelId, content }),
};
