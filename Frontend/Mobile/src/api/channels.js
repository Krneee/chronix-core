import { api } from "./api";

export const channelsApi = {
    get: (channelId) => api.get(`/channels/${channelId}`),
    list: (serverId) => api.get(`/servers/${serverId}/channels`),
    create: (serverId, name, type = 0) => api.post(`/servers/${serverId}/channels`, { name, type }),
    update: (channelId, data) => api.put(`/channels/${channelId}`, data),
    remove: (channelId) => api.delete(`/channels/${channelId}`),
};
