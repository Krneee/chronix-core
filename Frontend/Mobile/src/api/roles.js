import { api } from "./api";

export const rolesApi = {
    list: (serverId) => api.get(`/roles?serverId=${serverId}`),
    get: (id) => api.get(`/roles/${id}`),
    // `data` may include `permissionIds` so a role's rights can be chosen
    // right when it's created (e.g. ticking "Administrator").
    create: (data) => api.post("/roles", data),
    update: (id, data) => api.put(`/roles/${id}`, data),
    patch: (id, data) => api.patch(`/roles/${id}`, data),
    remove: (id) => api.delete(`/roles/${id}`),
    // Just the list of permission ids ("administrator", "kick_members", ...)
    // currently granted to this role.
    permissions: (id) => api.get(`/roles/${id}/permissions`),
    // Replaces the role's entire permission set in one call.
    setPermissions: (id, permissionIds) => api.put(`/roles/${id}/permissions`, { permissionIds }),
    // Static catalog of every permission that can be granted, with labels —
    // lets the UI render checkboxes without hardcoding ids on this side too.
    permissionCatalog: () => api.get("/roles/permissions/catalog"),
};
