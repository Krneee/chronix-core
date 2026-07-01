import { api } from "./api";

export const friendshipsApi = {
    list: () => api.get("/friendships"),
    pending: () => api.get("/friendships/pending"),
    accept: (id) => api.patch(`/friendships/${id}/accept`),
    // Same DELETE endpoint serves two purposes depending on the friendship's
    // current status: declining a pending request, or removing an existing
    // friend. Both aliases point at it so call sites read clearly.
    decline: (id) => api.delete(`/friendships/${id}`),
    remove: (id) => api.delete(`/friendships/${id}`),
    // Blocking flips the friendship row to Status = Blocked instead of
    // deleting it — this is what stops the other user from re-adding us.
    block: (id) => api.patch(`/friendships/${id}/block`),
    sendByUsername: (username) => api.post("/friendships/by-username", { username }),
};
