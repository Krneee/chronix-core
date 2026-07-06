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
    // Same endpoint as `leave`, just named for the "remove someone else"
    // call site so it reads clearly (backend allows this for the owner or
    // anyone holding "kick_members").
    kick: (serverId, userId) => api.delete(`/servers/${serverId}/members/${userId}`),
    // Bans remove the membership (if any) and record the ban so the user
    // can't rejoin until unbanned.
    bans: (serverId) => api.get(`/servers/${serverId}/bans`),
    ban: (serverId, userId, reason) => api.post(`/servers/${serverId}/bans/${userId}`, reason ? { reason } : {}),
    unban: (serverId, userId) => api.delete(`/servers/${serverId}/bans/${userId}`),
    // Role ids explicitly assigned to a member (not the implicit default roles).
    memberRoles: (serverId, userId) => api.get(`/servers/${serverId}/members/${userId}/roles`),
    // Replaces a member's entire set of assigned roles in one call.
    setMemberRoles: (serverId, userId, roleIds) => api.put(`/servers/${serverId}/members/${userId}/roles`, { roleIds }),
    // Effective permission ids for the current user in this server — used to
    // decide whether to show role-management controls at all.
    myPermissions: (serverId) => api.get(`/servers/${serverId}/members/me/permissions`),
    // Owner-only: hands ownership to another existing member.
    transferOwnership: (serverId, newOwnerId) => api.put(`/servers/${serverId}/owner`, { newOwnerId }),
};

export const invitesApi = {
    received: () => api.get("/invites/received"),
    accept: (id) => api.post(`/invites/${id}/accept`),
    decline: (id) => api.delete(`/invites/${id}/decline`),
};
