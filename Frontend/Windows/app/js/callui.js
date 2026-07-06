// Shared, good-looking incoming-call UI. Shown on every page that loads it, so
// you see (and hear) a call no matter where you are in the app.
//
// Standalone module exposing window.ChronixCallUI:
//   showIncoming({ name, avatarUrl, onAccept, onDecline })  → ringing card + tone
//   hideIncoming()                                          → dismiss + stop tone
(function () {
    if (window.ChronixCallUI) return;

    let overlay = null;
    let ringTimer = null;
    let audioCtx = null;
    let ringAudio = null;

    // Resolve the ringtone relative to THIS script's URL (not the document), so the
    // path is correct from both index.html and the nested directmessages.html.
    // callui.js lives in app/js/, the tune in Frontend/Tunes/ → up three levels.
    const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || "";
    const RING_URL = SCRIPT_SRC
        ? new URL("../../../Tunes/VoIP Ringtone.mp3", SCRIPT_SRC).href
        : "";

    function injectStyles() {
        if (document.getElementById("chronix-call-styles")) return;
        const style = document.createElement("style");
        style.id = "chronix-call-styles";
        style.textContent = `
            #chronix-call-overlay {
                position: fixed;
                inset: 0;
                z-index: 5000;
                display: none;
                align-items: flex-start;
                justify-content: center;
                background: rgba(10, 12, 20, 0.45);
                backdrop-filter: blur(2px);
            }
            .chronix-call-card {
                margin-top: 64px;
                width: 320px;
                max-width: calc(100vw - 32px);
                background: linear-gradient(180deg, #23283e 0%, #1b1f30 100%);
                border: 1px solid #3a3f55;
                border-radius: 16px;
                box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
                padding: 22px 20px 20px;
                color: #fff;
                text-align: center;
                animation: chronix-call-in 0.22s ease;
            }
            @keyframes chronix-call-in {
                from { opacity: 0; transform: translateY(-14px) scale(0.97); }
                to   { opacity: 1; transform: translateY(0) scale(1); }
            }
            .chronix-call-label {
                font-size: 12px;
                letter-spacing: 0.08em;
                text-transform: uppercase;
                color: #8a93a6;
            }
            .chronix-call-avatar-wrap {
                position: relative;
                width: 88px; height: 88px;
                margin: 14px auto 12px;
            }
            .chronix-call-avatar {
                width: 88px; height: 88px;
                border-radius: 50%;
                background: #5865f2;
                background-size: cover; background-position: center;
                display: flex; align-items: center; justify-content: center;
                font-size: 34px; font-weight: 600;
                position: relative; z-index: 1;
            }
            .chronix-call-avatar-wrap::before,
            .chronix-call-avatar-wrap::after {
                content: "";
                position: absolute; inset: 0;
                border-radius: 50%;
                border: 2px solid #3ba55d;
                animation: chronix-call-pulse 1.8s ease-out infinite;
            }
            .chronix-call-avatar-wrap::after { animation-delay: 0.9s; }
            @keyframes chronix-call-pulse {
                0%   { transform: scale(1);   opacity: 0.7; }
                100% { transform: scale(1.6); opacity: 0; }
            }
            .chronix-call-name { font-size: 20px; font-weight: 700; margin-bottom: 2px; }
            .chronix-call-sub { font-size: 13px; color: #aab; margin-bottom: 20px; }
            .chronix-call-actions { display: flex; justify-content: center; gap: 40px; }
            .chronix-call-btn {
                display: flex; flex-direction: column; align-items: center; gap: 6px;
                border: none; background: none; color: #c7cdda; cursor: pointer; font-size: 12px;
            }
            .chronix-call-btn .ring {
                width: 56px; height: 56px; border-radius: 50%;
                display: flex; align-items: center; justify-content: center;
                transition: transform 0.12s ease, filter 0.12s ease;
            }
            .chronix-call-btn:hover .ring { transform: scale(1.06); filter: brightness(1.1); }
            .chronix-call-btn.accept .ring { background: #3ba55d; }
            .chronix-call-btn.decline .ring { background: #ed4245; }
            .chronix-call-btn.decline .ring svg { transform: rotate(135deg); }
        `;
        document.head.appendChild(style);
    }

    function t(key) {
        return window.ChronixI18n ? ChronixI18n.t(key) : key;
    }

    function phoneSvg() {
        return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.362 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.338 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`;
    }

    function build() {
        if (overlay) return overlay;
        overlay = document.createElement("div");
        overlay.id = "chronix-call-overlay";
        overlay.innerHTML = `
            <div class="chronix-call-card">
                <div class="chronix-call-label" id="chronix-call-label"></div>
                <div class="chronix-call-avatar-wrap">
                    <div class="chronix-call-avatar" id="chronix-call-avatar"></div>
                </div>
                <div class="chronix-call-name" id="chronix-call-name"></div>
                <div class="chronix-call-sub" id="chronix-call-sub"></div>
                <div class="chronix-call-actions">
                    <button class="chronix-call-btn decline" id="chronix-call-decline">
                        <span class="ring">${phoneSvg()}</span> <span id="chronix-call-decline-label"></span>
                    </button>
                    <button class="chronix-call-btn accept" id="chronix-call-accept">
                        <span class="ring">${phoneSvg()}</span> <span id="chronix-call-accept-label"></span>
                    </button>
                </div>
            </div>`;
        document.body.appendChild(overlay);
        return overlay;
    }

    // Loops the ringtone from Frontend/Tunes while the card is up. Falls back to a
    // synthesized two-tone beep if the file can't be loaded/played.
    function startRing() {
        stopRing();
        if (RING_URL) {
            try {
                ringAudio = new Audio(RING_URL);
                ringAudio.loop = true;
                ringAudio.volume = 0.8;
                const p = ringAudio.play();
                if (p && p.catch) p.catch(() => startBeep());
                return;
            } catch (_) { /* fall through to the beep */ }
        }
        startBeep();
    }

    function stopRing() {
        if (ringAudio) {
            try { ringAudio.pause(); ringAudio.currentTime = 0; } catch (_) {}
            ringAudio = null;
        }
        stopBeep();
    }

    // Synthesized fallback: a gentle two-tone beep that loops every 2s.
    function startBeep() {
        stopBeep();
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === "suspended") audioCtx.resume();
            const beep = () => {
                [0, 0.4].forEach((offset) => {
                    const osc = audioCtx.createOscillator();
                    const gain = audioCtx.createGain();
                    const t = audioCtx.currentTime + offset;
                    osc.frequency.value = 480;
                    osc.connect(gain); gain.connect(audioCtx.destination);
                    gain.gain.setValueAtTime(0.0001, t);
                    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
                    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
                    osc.start(t); osc.stop(t + 0.34);
                });
            };
            beep();
            ringTimer = setInterval(beep, 2000);
        } catch (_) { /* no audio — visual only */ }
    }

    function stopBeep() {
        if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
    }

    function showIncoming({ name, avatarUrl, onAccept, onDecline } = {}) {
        injectStyles();
        build();

        overlay.querySelector("#chronix-call-label").textContent = t("call.incoming");
        overlay.querySelector("#chronix-call-sub").textContent = t("call.wantsToTalk");
        overlay.querySelector("#chronix-call-decline-label").textContent = t("action.decline");
        overlay.querySelector("#chronix-call-accept-label").textContent = t("action.accept");

        const avatarEl = overlay.querySelector("#chronix-call-avatar");
        avatarEl.textContent = "";
        avatarEl.style.backgroundImage = "";
        if (avatarUrl) avatarEl.style.backgroundImage = `url("${avatarUrl}")`;
        else avatarEl.textContent = (name || "?").slice(0, 1).toUpperCase();

        overlay.querySelector("#chronix-call-name").textContent = name || t("call.callerFallback");

        const accept = overlay.querySelector("#chronix-call-accept");
        const decline = overlay.querySelector("#chronix-call-decline");
        // Replace nodes to drop any listeners from a previous call.
        const newAccept = accept.cloneNode(true);
        const newDecline = decline.cloneNode(true);
        accept.replaceWith(newAccept);
        decline.replaceWith(newDecline);
        newAccept.addEventListener("click", () => { hideIncoming(); if (onAccept) onAccept(); });
        newDecline.addEventListener("click", () => { hideIncoming(); if (onDecline) onDecline(); });

        overlay.style.display = "flex";
        startRing();
    }

    function hideIncoming() {
        if (overlay) overlay.style.display = "none";
        stopRing();
    }

    window.ChronixCallUI = { showIncoming, hideIncoming };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { showIncoming, hideIncoming };
    }
})();
