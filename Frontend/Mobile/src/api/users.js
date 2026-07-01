import { api } from "./api";

export const usersApi = {
    get:         (id)           => api.get(`/users/${id}`),
    changeEmail: (id, email)    => api.patch(`/users/${id}/email`, { email }),
    changePassword: (id, currentPassword, newPassword) =>
        api.post(`/users/${id}/change-password`, { currentPassword, newPassword }),
    // Deactivates the account without deleting data — hidden from user lists
    // and can't log in until the user logs in again (backend auto re-enables it).
    disable: (id) => api.post(`/users/${id}/disable`),
    // Permanently deletes the account and all of its data. Irreversible —
    // the caller must have already confirmed this with the user.
    remove: (id) => api.delete(`/users/${id}`),
};
