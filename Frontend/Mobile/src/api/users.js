import { api } from "./api";

export const usersApi = {
    get:         (id)           => api.get(`/users/${id}`),
    changeEmail: (id, email)    => api.patch(`/users/${id}/email`, { email }),
    changePassword: (id, currentPassword, newPassword) =>
        api.post(`/users/${id}/change-password`, { currentPassword, newPassword }),
};
