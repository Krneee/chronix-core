import { api } from "./api";

export const friendshipsApi = {
    list: () => api.get("/friendships"),
    pending: () => api.get("/friendships/pending"),
    accept: (id) => api.patch(`/friendships/${id}/accept`),
    decline: (id) => api.delete(`/friendships/${id}`),
    sendByUsername: (username) => api.post("/friendships/by-username", { username }),
};
