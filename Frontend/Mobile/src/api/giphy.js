import * as FileSystem from "expo-file-system";

// Public/client-side Giphy API key — this is the intended usage pattern for
// Giphy's API (same as their web/mobile SDKs), not a secret that needs to be
// hidden server-side.
const GIPHY_API_KEY = "v40CIruaukp5tN2qTKIzeolHQO6oFYqB";
const BASE_URL = "https://api.giphy.com/v1/gifs";

async function request(path, params) {
    const query = new URLSearchParams({ api_key: GIPHY_API_KEY, rating: "pg-13", ...params }).toString();
    const res = await fetch(`${BASE_URL}${path}?${query}`);
    if (!res.ok) throw new Error(`Giphy request failed (${res.status})`);
    const json = await res.json();
    return json.data;
}

export const giphyApi = {
    trending: (limit = 24) => request("/trending", { limit }),
    search: (query, limit = 24) => request("/search", { q: query, limit }),
};

// Downloads the chosen GIF and turns it into the same AttachmentInput shape
// the backend expects for a camera/library image (see pickImage.js) — Giphy
// URLs aren't something the backend can fetch on its own, so the GIF's bytes
// get embedded as a data URL and sent through the normal attachment path.
export async function gifToAttachment(gif) {
    // "downsized_medium" keeps well under the backend's 10MB attachment cap
    // while still being the real animated GIF — the small "fixed_width_small"
    // rendition used for the picker grid is too low-res to actually send.
    const rendition = gif.images.downsized_medium || gif.images.downsized || gif.images.original;
    const tmpPath = `${FileSystem.cacheDirectory}giphy-${gif.id}.gif`;

    await FileSystem.downloadAsync(rendition.url, tmpPath);
    const base64 = await FileSystem.readAsStringAsync(tmpPath, { encoding: FileSystem.EncodingType.Base64 });
    // fileSize isn't reported by the download, so fall back to the decoded
    // byte length of the base64 payload, same as camera/library attachments.
    const fileSize = Math.floor((base64.length * 3) / 4);

    return {
        fileName: `${gif.id}.gif`,
        mimeType: "image/gif",
        fileSize,
        dataUrl: `data:image/gif;base64,${base64}`,
    };
}
