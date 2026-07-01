import { api } from "./api";

export const rolesApi = {
    list: (serverId) => api.get(`/roles?serverId=${serverId}`),
    get: (id) => api.get(`/roles/${id}`),
    create: (data) => api.post("/roles", data),
    update: (id, data) => api.put(`/roles/${id}`, data),
    patch: (id, data) => api.patch(`/roles/${id}`, data),
    remove: (id) => api.delete(`/roles/${id}`),
    // Just the list of permission ids ("administrator", "kick_members", ...)
    // currently granted to this role.
    permissions: (id) => api.get(`/roles/${id}/permissions`),
    // Replaces the role's entire permission set in one call. The backend
    // ignores permissions passed to create(), so this always has to be
    // called as its own request after a role exists.
    setPermissions: (id, permissionIds) => api.put(`/roles/${id}/permissions`, { permissionIds }),
};

// Mirrors the backend's Model/permissions.cs Permissions.All list exactly —
// there's no catalog endpoint, so the ids + display copy live here. If the
// backend list changes, update both sides together.
export const PERMISSION_CATALOG = [
    { id: "administrator", label: "Administrator", description: "Full access to everything in this server, bypassing all other permission checks." },
    { id: "manage_server", label: "Manage Server", description: "Edit the server's name, icon and description." },
    { id: "manage_roles", label: "Manage Roles", description: "Create, edit and delete roles." },
    { id: "manage_channels", label: "Manage Channels", description: "Create, edit and delete text channels." },
    { id: "kick_members", label: "Kick Members", description: "Remove members from the server." },
    { id: "ban_members", label: "Ban Members", description: "Permanently ban members from the server." },
    { id: "delete_messages", label: "Delete Messages", description: "Delete messages sent by others." },
    { id: "send_messages", label: "Send Messages", description: "Send messages in text channels." },
    { id: "create_invite", label: "Create Invite", description: "Create invites to this server." },
];
