// Shared composer helpers: insert emojis into a message input, pick a file to
// attach (with a size limit), and render message attachments.
//
// Exposes window.ChronixCompose. Used by both the server view and the DM view.
(function () {
    if (window.ChronixCompose) return;

    // Without this, dropping a file anywhere Electron doesn't otherwise handle
    // it navigates the whole window to file://<dropped path> instead of doing
    // nothing — block that globally, not just inside the drop zones below.
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => e.preventDefault());

    // Keep in sync with the backend limit (MessagesController.MaxAttachmentBytes).
    const MAX_BYTES = 10 * 1024 * 1024;

    const EMOJIS = [
        "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "🙂", "🙃",
        "😉", "😊", "😍", "😘", "😎", "🤩", "🥳", "🤔", "😐", "😴",
        "😢", "😭", "😡", "😱", "👍", "👎", "👏", "🙏", "💪", "🔥",
        "🎉", "❤️", "🧡", "💛", "💚", "💙", "💜", "⭐", "✅", "👀",
    ];

    let panel = null;
    function closePanel() { if (panel) { panel.remove(); panel = null; } }
    document.addEventListener("click", (e) => {
        if (panel && !panel.contains(e.target) && e.target !== panel._anchor) closePanel();
    });

    function insertAtCaret(input, text) {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.value = input.value.slice(0, start) + text + input.value.slice(end);
        const caret = start + text.length;
        input.focus();
        input.setSelectionRange(caret, caret);
    }

    // Wire an emoji button to an input: clicking opens a panel; picking inserts
    // the emoji at the caret (panel stays open so you can add several).
    function attachEmojiButton(button, input) {
        if (!button || !input) return;
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            if (panel) { closePanel(); return; }
            panel = document.createElement("div");
            panel.className = "emoji-panel";
            panel._anchor = button;
            EMOJIS.forEach((em) => {
                const opt = document.createElement("span");
                opt.className = "emoji-option";
                opt.textContent = em;
                opt.addEventListener("click", () => insertAtCaret(input, em));
                panel.appendChild(opt);
            });
            document.body.appendChild(panel);
            const r = button.getBoundingClientRect();
            const pw = panel.offsetWidth || 240;
            const ph = panel.offsetHeight || 200;
            panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pw - 8))}px`;
            panel.style.top = `${Math.max(8, r.top - ph - 8)}px`;
        });
    }

    // Windows' native file dialog leaves File.type empty for some images (odd
    // extensions, network paths, ...), which used to make them fall back to the
    // generic file chip instead of previewing inline. Guess from the extension
    // as a fallback, both when picking a file and when rendering one back.
    const IMAGE_EXTENSION_MIME_TYPES = {
        jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
        webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml",
    };
    function guessImageMimeType(fileName) {
        const ext = (fileName || "").split(".").pop().toLowerCase();
        return IMAGE_EXTENSION_MIME_TYPES[ext] || null;
    }

    // iPhones send photos as HEIC/HEIF, which Chromium can't decode at all (not
    // a MIME-detection gap like the ones above — there's just no built-in
    // decoder). heic2any (bundled, WASM-based, no network calls) converts it to
    // a JPEG before we ever build the data URL, so recipients can actually see it.
    const HEIC_EXTENSIONS = ["heic", "heif"];
    const HEIC_MIME_TYPES = ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"];
    function isHeicFile(file) {
        const ext = (file.name || "").split(".").pop().toLowerCase();
        return HEIC_EXTENSIONS.includes(ext) || HEIC_MIME_TYPES.includes((file.type || "").toLowerCase());
    }

    // Validates size, converts HEIC→JPEG if needed, and reads the file into a
    // data URL — the full pipeline shared by the file-picker button and drag/drop.
    // Calls onFile({ fileName, mimeType, fileSize, dataUrl }) once ready; resolves
    // when done (success or a handled/alerted failure) so callers can await it.
    async function processAttachedFile(file, onFile) {
        if (!file) return;
        if (file.size > MAX_BYTES) {
            alert(`"${file.name}" ist zu groß (max ${Math.round(MAX_BYTES / 1024 / 1024)} MB).`);
            return;
        }

        if (isHeicFile(file) && window.heic2any) {
            try {
                const converted = await window.heic2any({ blob: file, toType: "image/jpeg", quality: 0.85 });
                const jpegBlob = Array.isArray(converted) ? converted[0] : converted;
                const newName = file.name.replace(/\.(heic|heif)$/i, "") + ".jpg";
                file = new File([jpegBlob], newName, { type: "image/jpeg" });
            } catch (err) {
                alert(`"${file.name}" konnte nicht konvertiert werden: ${(err && err.message) || err}`);
                return;
            }
            if (file.size > MAX_BYTES) {
                alert(`"${file.name}" ist nach der Konvertierung zu groß (max ${Math.round(MAX_BYTES / 1024 / 1024)} MB).`);
                return;
            }
        }

        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                onFile({
                    fileName: file.name,
                    mimeType: file.type || guessImageMimeType(file.name) || "application/octet-stream",
                    fileSize: file.size,
                    dataUrl: reader.result,
                });
                resolve();
            };
            reader.onerror = () => { alert("Datei konnte nicht gelesen werden."); resolve(); };
            reader.readAsDataURL(file);
        });
    }

    // Wire a "+" button to a hidden file input. On pick, validate the size and
    // hand the file back as { fileName, mimeType, fileSize, dataUrl }.
    function attachFileButton(button, onFile) {
        if (!button) return;
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.style.display = "none";
        document.body.appendChild(fileInput);

        button.addEventListener("click", () => { fileInput.value = ""; fileInput.click(); });
        fileInput.addEventListener("change", async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            const prevTitle = button.title;
            button.disabled = true;
            button.title = "Wird verarbeitet…";
            try {
                await processAttachedFile(file, onFile);
            } finally {
                button.disabled = false;
                button.title = prevTitle;
            }
        });
    }

    // Wire a container (e.g. the message list) so dropping files from Explorer
    // attaches them the same way the "+" button does — one onFile call per
    // dropped file. Toggles dropZoneClass while a drag is hovering over it.
    function attachDropZone(zone, onFile, dropZoneClass = "drag-over") {
        if (!zone) return;
        let dragDepth = 0; // dragenter/dragleave fire per child element, so count them

        zone.addEventListener("dragover", (e) => {
            if (!e.dataTransfer || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
        });

        zone.addEventListener("dragenter", (e) => {
            if (!e.dataTransfer || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            dragDepth++;
            zone.classList.add(dropZoneClass);
        });

        zone.addEventListener("dragleave", () => {
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) zone.classList.remove(dropZoneClass);
        });

        zone.addEventListener("drop", async (e) => {
            if (!e.dataTransfer || !e.dataTransfer.files.length) return;
            e.preventDefault();
            dragDepth = 0;
            zone.classList.remove(dropZoneClass);

            const files = [...e.dataTransfer.files];
            for (const file of files) {
                await processAttachedFile(file, onFile);
            }
        });
    }

    // ── Image lightbox ───────────────────────────────────────────────────────
    // A single overlay reused for every image click, styled via its own
    // injected stylesheet (same self-contained pattern as callui.js).
    let lightbox = null;

    function injectLightboxStyles() {
        if (document.getElementById("chronix-lightbox-styles")) return;
        const style = document.createElement("style");
        style.id = "chronix-lightbox-styles";
        style.textContent = `
            #chronix-image-lightbox {
                position: fixed; inset: 0; z-index: 6000; display: none;
                align-items: center; justify-content: center;
                background: rgba(8, 9, 14, 0.88);
                cursor: zoom-out;
                animation: chronix-lightbox-in 0.15s ease;
            }
            @keyframes chronix-lightbox-in { from { opacity: 0; } to { opacity: 1; } }
            #chronix-image-lightbox img {
                max-width: 90vw; max-height: 88vh;
                border-radius: 8px;
                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
                cursor: default;
            }
            #chronix-image-lightbox .chronix-lightbox-close {
                position: absolute; top: 18px; right: 22px;
                background: none; border: none; color: #fff;
                font-size: 28px; line-height: 1; cursor: pointer;
                opacity: 0.85;
            }
            #chronix-image-lightbox .chronix-lightbox-close:hover { opacity: 1; }
        `;
        document.head.appendChild(style);
    }

    function ensureLightbox() {
        if (lightbox) return lightbox;
        injectLightboxStyles();

        lightbox = document.createElement("div");
        lightbox.id = "chronix-image-lightbox";

        const img = document.createElement("img");
        const closeBtn = document.createElement("button");
        closeBtn.className = "chronix-lightbox-close";
        closeBtn.title = "Schließen (ESC)";
        closeBtn.textContent = "✕";

        lightbox.append(img, closeBtn);
        document.body.appendChild(lightbox);
        lightbox._img = img;

        // Click the backdrop (not the image itself) or the ✕ to close.
        lightbox.addEventListener("click", (e) => { if (e.target === lightbox) closeLightbox(); });
        closeBtn.addEventListener("click", closeLightbox);
        document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeLightbox(); });

        return lightbox;
    }

    function openLightbox(url, fileName) {
        const overlay = ensureLightbox();
        overlay._img.src = url;
        overlay._img.alt = fileName || "";
        overlay.style.display = "flex";
    }

    function closeLightbox() {
        if (lightbox) lightbox.style.display = "none";
    }

    function formatSize(bytes) {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    }

    // Render a message's attachments into a container. Images show inline; other
    // files show as a download chip. Accepts server DTOs (fileUrl) or freshly
    // picked files (dataUrl).
    function renderAttachments(container, attachments) {
        if (!container || !attachments || !attachments.length) return;
        attachments.forEach((a) => {
            const url = a.fileUrl || a.dataUrl;
            if (!url) return;
            const isImage = (a.mimeType || "").startsWith("image/") || !!guessImageMimeType(a.fileName);
            if (isImage) {
                const img = document.createElement("img");
                img.className = "attachment-image";
                img.src = url;
                img.alt = a.fileName || "";
                img.title = a.fileName || "";
                img.addEventListener("click", () => openLightbox(url, a.fileName));
                container.appendChild(img);
            } else {
                const link = document.createElement("a");
                link.className = "attachment-file";
                link.href = url;
                link.download = a.fileName || "download";
                const name = document.createElement("span");
                name.className = "att-name";
                name.textContent = a.fileName || "Datei";
                const size = document.createElement("span");
                size.className = "att-size";
                size.textContent = formatSize(a.fileSize || 0);
                link.append("📎 ", name, " ", size);
                container.appendChild(link);
            }
        });
    }

    // ── Pending-attachment staging ───────────────────────────────────────────
    // Files picked or dropped land here first (shown as removable chips above
    // the input) instead of sending immediately — the caller reads .list() when
    // the user actually hits send, then calls .clear().
    function createAttachmentStaging(container) {
        const items = []; // { fileName, mimeType, fileSize, dataUrl }

        function render() {
            if (!container) return;
            container.innerHTML = "";
            container.style.display = items.length ? "flex" : "none";
            items.forEach((att, index) => {
                const isImage = (att.mimeType || "").startsWith("image/") || !!guessImageMimeType(att.fileName);
                const chip = document.createElement("div");
                chip.className = "staged-attachment";

                if (isImage) {
                    const img = document.createElement("img");
                    img.className = "staged-attachment-thumb";
                    img.src = att.dataUrl;
                    img.alt = att.fileName || "";
                    chip.appendChild(img);
                } else {
                    const icon = document.createElement("span");
                    icon.textContent = "📎";
                    chip.appendChild(icon);
                }

                const name = document.createElement("span");
                name.className = "staged-attachment-name";
                name.textContent = att.fileName || "Datei";
                chip.appendChild(name);

                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "staged-attachment-remove";
                remove.title = "Entfernen";
                remove.textContent = "✕";
                remove.addEventListener("click", () => { items.splice(index, 1); render(); });
                chip.appendChild(remove);

                container.appendChild(chip);
            });
        }

        return {
            add(att) { items.push(att); render(); },
            list() { return items.slice(); },
            clear() { items.length = 0; render(); },
            isEmpty() { return items.length === 0; },
        };
    }

    window.ChronixCompose = {
        MAX_BYTES, attachEmojiButton, attachFileButton, attachDropZone,
        renderAttachments, formatSize, createAttachmentStaging,
    };
})();
