import { api } from "./api";

export const serversApi = {
    mine: () => api.get("/servers/mine"),
    get: (serverId) => api.get(`/servers/${serverId}`),
    members: (serverId) => api.get(`/servers/${serverId}/members`),
    create: (data) => {
        const payload = typeof data === "string" ? { name: data } : data;
        return api.post("/servers", { isPublic: false, ...payload });
    },
    update: (serverId, data) => api.put(`/servers/${serverId}`, data),
    remove: (serverId) => api.delete(`/servers/${serverId}`),
    invite: (serverId, targetUserId) => api.post(`/servers/${serverId}/invites/send`, { targetUserId }),
    // Same endpoint the owner uses to kick someone else — here userId is
    // always the caller's own id, which the backend allows for any member
    // (only the owner is blocked from removing themselves this way, since
    // they have to delete the server instead).
    leave: (serverId, userId) => api.delete(`/servers/${serverId}/members/${userId}`),
};

export const invitesApi = {
    received: () => api.get("/invites/received"),
    accept: (id) => api.post(`/invites/${id}/accept`),
    decline: (id) => api.delete(`/invites/${id}/decline`),
};
