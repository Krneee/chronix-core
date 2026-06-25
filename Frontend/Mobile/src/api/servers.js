import { api } from "./api";

export const serversApi = {
    mine: () => api.get("/servers/mine"),
    members: (serverId) => api.get(`/servers/${serverId}/members`),
    create: (name) => api.post("/servers", { name, isPublic: false }),
    invite: (serverId, targetUserId) => api.post(`/servers/${serverId}/invites/send`, { targetUserId }),
};

export const invitesApi = {
    received: () => api.get("/invites/received"),
    accept: (id) => api.post(`/invites/${id}/accept`),
    decline: (id) => api.delete(`/invites/${id}/decline`),
};
