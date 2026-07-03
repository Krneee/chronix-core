import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

function loadComposeModule() {
    document.body.innerHTML = "";
    document.head.querySelectorAll("#chronix-lightbox-styles").forEach((el) => el.remove());
    delete window.ChronixCompose;
    delete window.ChronixI18n;
    delete window.heic2any;
    const modulePath = require.resolve("../js/compose.js");
    delete require.cache[modulePath];
    return require("../js/compose.js");
}

function fakeDataTransfer(files, types = ["Files"]) {
    return { types, files, dropEffect: "" };
}

function fireWithDataTransfer(target, type, dataTransfer) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer, configurable: true });
    target.dispatchEvent(event);
    return event;
}

describe("compose.js", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("exposes the shared 10MB attachment size limit", () => {
        const { MAX_BYTES } = loadComposeModule();
        expect(MAX_BYTES).toBe(10 * 1024 * 1024);
    });

    describe("guessImageMimeType", () => {
        it.each([
            ["photo.jpg", "image/jpeg"],
            ["photo.jpeg", "image/jpeg"],
            ["photo.png", "image/png"],
            ["photo.gif", "image/gif"],
            ["photo.webp", "image/webp"],
            ["photo.bmp", "image/bmp"],
            ["photo.svg", "image/svg+xml"],
        ])("maps %s to %s", (fileName, expected) => {
            const { guessImageMimeType } = loadComposeModule();
            expect(guessImageMimeType(fileName)).toBe(expected);
        });

        it("is case-insensitive", () => {
            const { guessImageMimeType } = loadComposeModule();
            expect(guessImageMimeType("PHOTO.JPG")).toBe("image/jpeg");
        });

        it("returns null for an unknown or missing extension", () => {
            const { guessImageMimeType } = loadComposeModule();
            expect(guessImageMimeType("document.pdf")).toBeNull();
            expect(guessImageMimeType("")).toBeNull();
            expect(guessImageMimeType(undefined)).toBeNull();
        });
    });

    describe("isHeicFile", () => {
        it("recognizes .heic/.heif extensions regardless of MIME type", () => {
            const { isHeicFile } = loadComposeModule();
            expect(isHeicFile({ name: "photo.HEIC", type: "" })).toBe(true);
            expect(isHeicFile({ name: "photo.heif", type: "application/octet-stream" })).toBe(true);
        });

        it("recognizes HEIC MIME types regardless of extension", () => {
            const { isHeicFile } = loadComposeModule();
            expect(isHeicFile({ name: "photo.bin", type: "image/heic" })).toBe(true);
            expect(isHeicFile({ name: "photo.bin", type: "IMAGE/HEIF-SEQUENCE" })).toBe(true);
        });

        it("returns false for a regular image", () => {
            const { isHeicFile } = loadComposeModule();
            expect(isHeicFile({ name: "photo.jpg", type: "image/jpeg" })).toBe(false);
        });
    });

    describe("formatSize", () => {
        it("formats bytes, kilobytes, and megabytes appropriately", () => {
            const { formatSize } = loadComposeModule();
            expect(formatSize(500)).toBe("500 B");
            expect(formatSize(2048)).toBe("2.0 KB");
            expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
        });
    });

    describe("insertAtCaret", () => {
        it("inserts text at the caret and moves the caret after it", () => {
            const { insertAtCaret } = loadComposeModule();
            const input = document.createElement("input");
            document.body.appendChild(input);
            input.value = "hello world";
            input.setSelectionRange(5, 5); // right after "hello"

            insertAtCaret(input, "!!!");

            expect(input.value).toBe("hello!!! world");
            expect(input.selectionStart).toBe(8);
            expect(document.activeElement).toBe(input);
        });

        it("replaces a selection when there is one", () => {
            const { insertAtCaret } = loadComposeModule();
            const input = document.createElement("input");
            document.body.appendChild(input);
            input.value = "hello world";
            input.setSelectionRange(0, 5); // selects "hello"

            insertAtCaret(input, "hi");

            expect(input.value).toBe("hi world");
        });
    });

    describe("attachEmojiButton", () => {
        it("does nothing when button or input is missing", () => {
            const { attachEmojiButton } = loadComposeModule();
            expect(() => attachEmojiButton(null, document.createElement("input"))).not.toThrow();
            expect(() => attachEmojiButton(document.createElement("button"), null)).not.toThrow();
        });

        it("opens a panel with every emoji as an option", () => {
            const { attachEmojiButton, EMOJIS } = loadComposeModule();
            const button = document.createElement("button");
            const input = document.createElement("input");
            document.body.append(button, input);
            attachEmojiButton(button, input);

            button.click();

            expect(document.querySelectorAll(".emoji-option")).toHaveLength(EMOJIS.length);
        });

        it("picking an emoji inserts it and keeps the panel open", () => {
            const { attachEmojiButton } = loadComposeModule();
            const button = document.createElement("button");
            const input = document.createElement("input");
            document.body.append(button, input);
            attachEmojiButton(button, input);
            button.click();

            document.querySelector(".emoji-option").click();

            expect(input.value.length).toBeGreaterThan(0);
            expect(document.querySelector(".emoji-panel")).not.toBeNull();
        });

        it("clicking the button again closes an open panel", () => {
            const { attachEmojiButton } = loadComposeModule();
            const button = document.createElement("button");
            const input = document.createElement("input");
            document.body.append(button, input);
            attachEmojiButton(button, input);

            button.click();
            expect(document.querySelector(".emoji-panel")).not.toBeNull();
            button.click();

            expect(document.querySelector(".emoji-panel")).toBeNull();
        });

        it("clicking outside the panel closes it", () => {
            const { attachEmojiButton } = loadComposeModule();
            const button = document.createElement("button");
            const input = document.createElement("input");
            document.body.append(button, input);
            attachEmojiButton(button, input);
            button.click();

            document.body.click();

            expect(document.querySelector(".emoji-panel")).toBeNull();
        });
    });

    describe("processAttachedFile", () => {
        it("resolves without calling onFile when given no file", async () => {
            const { processAttachedFile } = loadComposeModule();
            const onFile = vi.fn();

            await processAttachedFile(null, onFile);

            expect(onFile).not.toHaveBeenCalled();
        });

        it("alerts and stops when the file is too large", async () => {
            global.alert = vi.fn();
            const { processAttachedFile, MAX_BYTES } = loadComposeModule();
            const file = new File(["x".repeat(10)], "big.png", { type: "image/png" });
            Object.defineProperty(file, "size", { value: MAX_BYTES + 1 });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("error.fileTooLarge"));
            expect(onFile).not.toHaveBeenCalled();
        });

        it("reads a normal file into a data URL and calls onFile with its metadata", async () => {
            const { processAttachedFile } = loadComposeModule();
            const file = new File(["hello"], "note.txt", { type: "text/plain" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(onFile).toHaveBeenCalledWith(expect.objectContaining({
                fileName: "note.txt",
                mimeType: "text/plain",
                fileSize: file.size,
            }));
            expect(onFile.mock.calls[0][0].dataUrl).toMatch(/^data:/);
        });

        it("falls back to a guessed MIME type when File.type is empty", async () => {
            const { processAttachedFile } = loadComposeModule();
            const file = new File(["x"], "photo.png", { type: "" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(onFile).toHaveBeenCalledWith(expect.objectContaining({ mimeType: "image/png" }));
        });

        it("falls back to application/octet-stream when neither type nor extension is known", async () => {
            const { processAttachedFile } = loadComposeModule();
            const file = new File(["x"], "mystery", { type: "" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(onFile).toHaveBeenCalledWith(expect.objectContaining({ mimeType: "application/octet-stream" }));
        });

        it("converts a HEIC file to JPEG via window.heic2any before reading it", async () => {
            const { processAttachedFile } = loadComposeModule();
            window.heic2any = vi.fn().mockResolvedValue(new Blob(["fake-jpeg"], { type: "image/jpeg" })); // read at call time, so set after loading the module
            const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(window.heic2any).toHaveBeenCalledWith(expect.objectContaining({ blob: file, toType: "image/jpeg" }));
            expect(onFile).toHaveBeenCalledWith(expect.objectContaining({ fileName: "photo.jpg", mimeType: "image/jpeg" }));
        });

        it("uses the first item when heic2any resolves with an array", async () => {
            const { processAttachedFile } = loadComposeModule();
            window.heic2any = vi.fn().mockResolvedValue([new Blob(["a"], { type: "image/jpeg" }), new Blob(["b"])]); // read at call time, so set after loading the module
            const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(onFile).toHaveBeenCalled();
        });

        it("skips conversion when heic2any isn't available, but still attaches the raw file", async () => {
            const { processAttachedFile } = loadComposeModule();
            const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(onFile).toHaveBeenCalledWith(expect.objectContaining({ fileName: "photo.heic" }));
        });

        it("alerts and stops when HEIC conversion fails", async () => {
            global.alert = vi.fn();
            const { processAttachedFile } = loadComposeModule();
            window.heic2any = vi.fn().mockRejectedValue(new Error("bad heic")); // read at call time, so set after loading the module
            const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("error.conversionFailed"));
            expect(onFile).not.toHaveBeenCalled();
        });

        it("alerts when the converted file is still too large", async () => {
            global.alert = vi.fn();
            const { processAttachedFile, MAX_BYTES } = loadComposeModule();
            // new File([blob], ...) reads the blob's real bytes, so a faked .size
            // getter wouldn't survive the HEIC->JPEG File reconstruction; use an
            // actually-oversized buffer instead.
            const bigBlob = new Blob([new Uint8Array(MAX_BYTES + 1)], { type: "image/jpeg" });
            window.heic2any = vi.fn().mockResolvedValue(bigBlob); // read at call time, so set after loading the module
            const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" });
            const onFile = vi.fn();

            await processAttachedFile(file, onFile);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("error.fileTooLargeAfterConversion"));
            expect(onFile).not.toHaveBeenCalled();
        });

        it("alerts when the FileReader fails", async () => {
            global.alert = vi.fn();
            const { processAttachedFile } = loadComposeModule();
            const file = new File(["x"], "note.txt", { type: "text/plain" });
            const onFile = vi.fn();
            const originalReadAsDataURL = FileReader.prototype.readAsDataURL;
            FileReader.prototype.readAsDataURL = function () { this.dispatchEvent(new Event("error")); };

            await processAttachedFile(file, onFile);

            expect(global.alert).toHaveBeenCalledWith("error.fileReadFailed");
            expect(onFile).not.toHaveBeenCalled();
            FileReader.prototype.readAsDataURL = originalReadAsDataURL;
        });
    });

    describe("attachFileButton", () => {
        it("does nothing when given a null button", () => {
            const { attachFileButton } = loadComposeModule();
            expect(() => attachFileButton(null, vi.fn())).not.toThrow();
        });

        it("clicking the button opens the hidden file input", () => {
            const { attachFileButton } = loadComposeModule();
            const button = document.createElement("button");
            document.body.appendChild(button);
            attachFileButton(button, vi.fn());
            const fileInput = document.querySelector('input[type="file"]');
            const clickSpy = vi.spyOn(fileInput, "click");

            button.click();

            expect(clickSpy).toHaveBeenCalled();
        });

        it("does nothing on change when no file was picked", async () => {
            const { attachFileButton } = loadComposeModule();
            const button = document.createElement("button");
            document.body.appendChild(button);
            const onFile = vi.fn();
            attachFileButton(button, onFile);
            const fileInput = document.querySelector('input[type="file"]');

            fileInput.dispatchEvent(new Event("change"));
            await Promise.resolve();

            expect(onFile).not.toHaveBeenCalled();
        });

        it("processes a picked file, toggling disabled/title while busy", async () => {
            const { attachFileButton } = loadComposeModule();
            const button = document.createElement("button");
            button.title = "Attach file";
            document.body.appendChild(button);
            const onFile = vi.fn();
            attachFileButton(button, onFile);
            const fileInput = document.querySelector('input[type="file"]');
            const file = new File(["x"], "note.txt", { type: "text/plain" });
            Object.defineProperty(fileInput, "files", { value: [file], configurable: true });

            fileInput.dispatchEvent(new Event("change"));
            await vi.waitFor(() => expect(onFile).toHaveBeenCalled());

            expect(button.disabled).toBe(false);
            expect(button.title).toBe("Attach file");
        });
    });

    describe("attachDropZone", () => {
        it("does nothing when given a null zone", () => {
            const { attachDropZone } = loadComposeModule();
            expect(() => attachDropZone(null, vi.fn())).not.toThrow();
        });

        it("ignores drag events that don't carry files", () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            attachDropZone(zone, vi.fn());
            const dt = fakeDataTransfer([], []);

            // compose.js also registers an unconditional window-level dragover
            // handler that always preventDefaults (to block Electron's default
            // file-drop navigation), so defaultPrevented is true regardless of
            // file content. The zone's own handler is only observable via
            // dropEffect, which it leaves untouched when there are no files.
            fireWithDataTransfer(zone, "dragover", dt);

            expect(dt.dropEffect).toBe("");
            expect(zone.classList.contains("drag-over")).toBe(false);
        });

        it("shows the drag-over class while a file is dragged over, and removes it on drop", async () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            const file = new File(["x"], "note.txt", { type: "text/plain" });
            attachDropZone(zone, vi.fn());

            fireWithDataTransfer(zone, "dragenter", fakeDataTransfer([file]));
            expect(zone.classList.contains("drag-over")).toBe(true);

            fireWithDataTransfer(zone, "drop", fakeDataTransfer([file]));
            await Promise.resolve();

            expect(zone.classList.contains("drag-over")).toBe(false);
        });

        it("only removes the drag-over class once every nested dragenter has a matching dragleave", () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            const file = new File(["x"], "note.txt", { type: "text/plain" });
            attachDropZone(zone, vi.fn());

            fireWithDataTransfer(zone, "dragenter", fakeDataTransfer([file]));
            fireWithDataTransfer(zone, "dragenter", fakeDataTransfer([file])); // e.g. entering a child element
            zone.dispatchEvent(new Event("dragleave", { bubbles: true }));
            expect(zone.classList.contains("drag-over")).toBe(true); // still one nested enter outstanding

            zone.dispatchEvent(new Event("dragleave", { bubbles: true }));
            expect(zone.classList.contains("drag-over")).toBe(false);
        });

        it("sets the copy drop effect while dragging files over the zone", () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            const file = new File(["x"], "note.txt", { type: "text/plain" });
            attachDropZone(zone, vi.fn());
            const dt = fakeDataTransfer([file]);

            fireWithDataTransfer(zone, "dragover", dt);

            expect(dt.dropEffect).toBe("copy");
        });

        it("calls onFile once per dropped file", async () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            const files = [new File(["a"], "a.txt", { type: "text/plain" }), new File(["b"], "b.txt", { type: "text/plain" })];
            const onFile = vi.fn();
            attachDropZone(zone, onFile);

            fireWithDataTransfer(zone, "drop", fakeDataTransfer(files));
            await vi.waitFor(() => expect(onFile).toHaveBeenCalledTimes(2));
        });

        it("does nothing when dropping with no files", async () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            const onFile = vi.fn();
            attachDropZone(zone, onFile);

            // compose.js also registers an unconditional window-level drop handler
            // that always preventDefaults, so defaultPrevented alone can't tell
            // the zone's own (no-op-on-no-files) handler apart from that global
            // one; onFile not being called is what's actually under test here.
            fireWithDataTransfer(zone, "drop", fakeDataTransfer([]));
            await Promise.resolve();

            expect(onFile).not.toHaveBeenCalled();
        });

        it("supports a custom drop-zone class name", () => {
            const { attachDropZone } = loadComposeModule();
            const zone = document.createElement("div");
            document.body.appendChild(zone);
            const file = new File(["x"], "note.txt", { type: "text/plain" });
            attachDropZone(zone, vi.fn(), "custom-hover");

            fireWithDataTransfer(zone, "dragenter", fakeDataTransfer([file]));

            expect(zone.classList.contains("custom-hover")).toBe(true);
        });
    });

    describe("renderAttachments", () => {
        it("does nothing when given no container or an empty/missing attachment list", () => {
            const { renderAttachments } = loadComposeModule();
            expect(() => renderAttachments(null, [{ dataUrl: "x" }])).not.toThrow();
            const container = document.createElement("div");
            renderAttachments(container, []);
            expect(container.children).toHaveLength(0);
        });

        it("skips attachments with no usable URL", () => {
            const { renderAttachments } = loadComposeModule();
            const container = document.createElement("div");
            renderAttachments(container, [{ fileName: "x.png" }]);
            expect(container.children).toHaveLength(0);
        });

        it("renders images inline and opens the lightbox on click", () => {
            const { renderAttachments } = loadComposeModule();
            const container = document.createElement("div");
            renderAttachments(container, [{ mimeType: "image/png", dataUrl: "data:image/png;base64,x", fileName: "a.png" }]);

            const img = container.querySelector(".attachment-image");
            expect(img).not.toBeNull();
            img.click();
            expect(document.getElementById("chronix-image-lightbox").style.display).toBe("flex");
        });

        it("renders non-images as a download chip with name and formatted size", () => {
            const { renderAttachments } = loadComposeModule();
            const container = document.createElement("div");
            renderAttachments(container, [{ mimeType: "application/pdf", fileUrl: "https://x/report.pdf", fileName: "report.pdf", fileSize: 2048 }]);

            const link = container.querySelector(".attachment-file");
            expect(link.href).toBe("https://x/report.pdf");
            expect(link.querySelector(".att-name").textContent).toBe("report.pdf");
            expect(link.querySelector(".att-size").textContent).toBe("2.0 KB");
        });

        it("falls back to a generic file name when none is given", () => {
            const { renderAttachments } = loadComposeModule();
            const container = document.createElement("div");
            renderAttachments(container, [{ mimeType: "application/pdf", fileUrl: "https://x/f" }]);

            expect(container.querySelector(".att-name").textContent).toBe("attach.fileFallback");
        });

        it("treats a file as an image based on its extension when the MIME type is missing", () => {
            const { renderAttachments } = loadComposeModule();
            const container = document.createElement("div");
            renderAttachments(container, [{ fileUrl: "https://x/a.png", fileName: "a.png" }]);

            expect(container.querySelector(".attachment-image")).not.toBeNull();
        });

        it("prefers fileUrl over dataUrl when both are present", () => {
            const { renderAttachments } = loadComposeModule();
            const container = document.createElement("div");
            renderAttachments(container, [{ mimeType: "image/png", fileUrl: "https://server/a.png", dataUrl: "data:image/png;base64,x" }]);

            expect(container.querySelector(".attachment-image").src).toBe("https://server/a.png");
        });
    });

    describe("createAttachmentStaging", () => {
        it("renders a chip for each added attachment and shows the container", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const container = document.createElement("div");
            const staging = createAttachmentStaging(container);

            staging.add({ fileName: "a.png", mimeType: "image/png", dataUrl: "data:image/png;base64,x" });

            expect(container.querySelectorAll(".staged-attachment")).toHaveLength(1);
            expect(container.style.display).toBe("flex");
        });

        it("shows a thumbnail for images and a generic icon otherwise", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const container = document.createElement("div");
            const staging = createAttachmentStaging(container);

            staging.add({ fileName: "a.png", mimeType: "image/png", dataUrl: "data:image/png;base64,x" });
            staging.add({ fileName: "a.pdf", mimeType: "application/pdf", dataUrl: "data:application/pdf;base64,x" });

            const chips = container.querySelectorAll(".staged-attachment");
            expect(chips[0].querySelector(".staged-attachment-thumb")).not.toBeNull();
            expect(chips[1].querySelector(".staged-attachment-thumb")).toBeNull();
        });

        it("falls back to a generic name when the attachment has none", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const container = document.createElement("div");
            const staging = createAttachmentStaging(container);

            staging.add({ mimeType: "image/png", dataUrl: "x" });

            expect(container.querySelector(".staged-attachment-name").textContent).toBe("attach.fileFallback");
        });

        it("list() returns a defensive copy that doesn't mutate internal state", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const staging = createAttachmentStaging(document.createElement("div"));
            staging.add({ fileName: "a.png" });

            const list = staging.list();
            list.push({ fileName: "b.png" });

            expect(staging.list()).toHaveLength(1);
        });

        it("isEmpty reflects whether any attachments are staged", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const staging = createAttachmentStaging(document.createElement("div"));
            expect(staging.isEmpty()).toBe(true);

            staging.add({ fileName: "a.png" });
            expect(staging.isEmpty()).toBe(false);
        });

        it("clear() empties the list and hides the container", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const container = document.createElement("div");
            const staging = createAttachmentStaging(container);
            staging.add({ fileName: "a.png" });

            staging.clear();

            expect(staging.isEmpty()).toBe(true);
            expect(container.style.display).toBe("none");
        });

        it("removing one staged attachment via its chip button leaves the others intact", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const container = document.createElement("div");
            const staging = createAttachmentStaging(container);
            staging.add({ fileName: "a.png" });
            staging.add({ fileName: "b.png" });

            container.querySelectorAll(".staged-attachment-remove")[0].click();

            expect(staging.list()).toEqual([{ fileName: "b.png" }]);
            expect(container.querySelectorAll(".staged-attachment")).toHaveLength(1);
        });

        it("does not throw when there's no container to render into", () => {
            const { createAttachmentStaging } = loadComposeModule();
            const staging = createAttachmentStaging(null);
            expect(() => staging.add({ fileName: "a.png" })).not.toThrow();
        });
    });

    describe("lightbox", () => {
        it("builds the overlay once and reuses it on subsequent opens", () => {
            const { ensureLightbox } = loadComposeModule();
            expect(ensureLightbox()).toBe(ensureLightbox());
        });

        it("opens with the given image URL/filename and closes via the close button", () => {
            const { openLightbox, closeLightbox } = loadComposeModule();

            openLightbox("https://x/a.png", "a.png");
            const overlay = document.getElementById("chronix-image-lightbox");
            expect(overlay.style.display).toBe("flex");
            expect(overlay.querySelector("img").src).toBe("https://x/a.png");

            closeLightbox();
            expect(overlay.style.display).toBe("none");
        });

        it("clicking the backdrop closes it, but clicking the image itself does not", () => {
            const { openLightbox } = loadComposeModule();
            openLightbox("https://x/a.png", "a.png");
            const overlay = document.getElementById("chronix-image-lightbox");

            overlay.querySelector("img").dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(overlay.style.display).toBe("flex");

            overlay.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(overlay.style.display).toBe("none");
        });

        it("clicking the close button closes it", () => {
            const { openLightbox } = loadComposeModule();
            openLightbox("https://x/a.png", "a.png");
            const overlay = document.getElementById("chronix-image-lightbox");

            overlay.querySelector(".chronix-lightbox-close").click();

            expect(overlay.style.display).toBe("none");
        });

        it("pressing Escape anywhere closes it", () => {
            const { openLightbox } = loadComposeModule();
            openLightbox("https://x/a.png", "a.png");
            const overlay = document.getElementById("chronix-image-lightbox");

            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

            expect(overlay.style.display).toBe("none");
        });

        it("closeLightbox is a no-op before the lightbox has ever been built", () => {
            const { closeLightbox } = loadComposeModule();
            expect(() => closeLightbox()).not.toThrow();
        });
    });
});
