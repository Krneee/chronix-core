// Shared composer helpers: insert emojis into a message input, pick a file to
// attach (with a size limit), and render message attachments.
//
// Exposes window.ChronixCompose. Used by both the server view and the DM view.
(function () {
    if (window.ChronixCompose) return;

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

    // Wire a "+" button to a hidden file input. On pick, validate the size and
    // hand the file back as { fileName, mimeType, fileSize, dataUrl }.
    function attachFileButton(button, onFile) {
        if (!button) return;
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.style.display = "none";
        document.body.appendChild(fileInput);

        button.addEventListener("click", () => { fileInput.value = ""; fileInput.click(); });
        fileInput.addEventListener("change", () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            if (file.size > MAX_BYTES) {
                alert(`"${file.name}" ist zu groß (max ${Math.round(MAX_BYTES / 1024 / 1024)} MB).`);
                return;
            }
            const reader = new FileReader();
            reader.onload = () => onFile({
                fileName: file.name,
                mimeType: file.type || "application/octet-stream",
                fileSize: file.size,
                dataUrl: reader.result,
            });
            reader.onerror = () => alert("Datei konnte nicht gelesen werden.");
            reader.readAsDataURL(file);
        });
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
            if ((a.mimeType || "").startsWith("image/")) {
                const img = document.createElement("img");
                img.className = "attachment-image";
                img.src = url;
                img.alt = a.fileName || "";
                img.title = a.fileName || "";
                img.addEventListener("click", () => window.open(url, "_blank"));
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

    window.ChronixCompose = { MAX_BYTES, attachEmojiButton, attachFileButton, renderAttachments, formatSize };
})();
