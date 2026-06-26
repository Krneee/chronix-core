import { api } from "./api";

export const usersApi = {
    get: (id) => api.get(`/users/${id}`),
};
