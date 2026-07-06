jest.mock("expo-file-system", () => ({
    cacheDirectory: "file:///cache/",
    downloadAsync: jest.fn(),
    readAsStringAsync: jest.fn(),
    EncodingType: { Base64: "base64" },
}));

import * as FileSystem from "expo-file-system";
import { gifToAttachment } from "./giphy";

describe("gifToAttachment", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        FileSystem.downloadAsync.mockResolvedValue({});
    });

    test("downloads the downsized_medium rendition when available", async () => {
        FileSystem.readAsStringAsync.mockResolvedValueOnce("QUJD"); // "ABC" base64

        const gif = {
            id: "abc123",
            images: {
                downsized_medium: { url: "https://giphy.example/medium.gif" },
                downsized: { url: "https://giphy.example/small.gif" },
                original: { url: "https://giphy.example/original.gif" },
            },
        };

        const attachment = await gifToAttachment(gif);

        expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
            "https://giphy.example/medium.gif",
            "file:///cache/giphy-abc123.gif"
        );
        expect(attachment.fileName).toBe("abc123.gif");
        expect(attachment.mimeType).toBe("image/gif");
        expect(attachment.dataUrl).toBe("data:image/gif;base64,QUJD");
    });

    test("falls back to downsized, then original, when smaller renditions are missing", async () => {
        FileSystem.readAsStringAsync.mockResolvedValue("QUJD");

        await gifToAttachment({ id: "x", images: { downsized: { url: "https://giphy.example/d.gif" } } });
        expect(FileSystem.downloadAsync).toHaveBeenLastCalledWith("https://giphy.example/d.gif", expect.any(String));

        await gifToAttachment({ id: "y", images: { original: { url: "https://giphy.example/o.gif" } } });
        expect(FileSystem.downloadAsync).toHaveBeenLastCalledWith("https://giphy.example/o.gif", expect.any(String));
    });

    test("derives fileSize from the decoded base64 byte length", async () => {
        // 4 base64 chars decode to 3 bytes.
        FileSystem.readAsStringAsync.mockResolvedValueOnce("QUJD");

        const attachment = await gifToAttachment({ id: "z", images: { original: { url: "https://giphy.example/o.gif" } } });

        expect(attachment.fileSize).toBe(3);
    });
});
