// Minimal, self-contained WebRTC engine loaded into a hidden WebView.
//
// React Native has no getUserMedia/RTCPeerConnection, and react-native-webrtc
// would require ejecting from managed Expo (native module -> prebuild -> a
// paid Apple Developer account just to get a dev build onto a phone). A plain
// browser engine (WKWebView/Chromium WebView) already implements full WebRTC,
// so instead of a native module this page runs *only* the media engine —
// getUserMedia, RTCPeerConnection, audio playback — inside an invisible
// WebView. All signaling (SignalR: JoinVoiceChannel/SendOffer/SendAnswer/
// SendIceCandidate/...) stays on the native side, on the SAME connection
// PresenceContext already has open, and is relayed into/out of this engine
// as small JSON command/event messages. This file has no UI, no SignalR, no
// login — that's the whole point, unlike Frontend/Web/app/js/voice.js which
// this was ported from.
//
// Loaded via `source={{ html: VOICE_ENGINE_HTML, baseUrl: ENGINE_BASE_URL }}`.
// baseUrl is set to an https:// origin (see VoiceContext.js) purely so the
// browser engine treats this as a secure context and allows getUserMedia —
// no request is ever actually made to that host.

export const VOICE_ENGINE_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body>
<script>
(function () {
    var peerConnections = {}; // peerId -> RTCPeerConnection
    var remoteAudioEls = {}; // peerId -> <audio>
    var localStream = null;
    var iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
    var muted = false;
    var deafened = false;
    // Timestamp of the last time we stopped the local mic tracks (leave /
    // failed join). Calling getUserMedia() again too soon after stop() can
    // hang indefinitely instead of resolving/rejecting — observed on a
    // confirmed-secure-context WebView on a rejoin right after a leave, so
    // this isn't a permissions/secure-context issue but a hardware-release
    // race. See "start-local" below.
    var lastStreamStopAt = 0;
    var MIN_REACQUIRE_GAP_MS = 600;

    function send(evt) {
        if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify(evt));
        }
    }

    function log(message) {
        send({ evt: "log", message: String(message) });
    }

    function getPeer(peerId) {
        var pc = peerConnections[peerId];
        if (pc) return pc;

        pc = new RTCPeerConnection({ iceServers: iceServers });
        peerConnections[peerId] = pc;

        if (localStream) {
            localStream.getTracks().forEach(function (track) {
                pc.addTrack(track, localStream);
            });
        }

        pc.onicecandidate = function (e) {
            if (e.candidate) {
                send({ evt: "ice-candidate", peerId: peerId, candidate: e.candidate.toJSON() });
            }
        };

        pc.onconnectionstatechange = function () {
            send({ evt: "peer-connection-state", peerId: peerId, state: pc.connectionState });
        };

        pc.ontrack = function (e) {
            var audioEl = remoteAudioEls[peerId];
            if (!audioEl) {
                audioEl = document.createElement("audio");
                audioEl.autoplay = true;
                audioEl.muted = deafened;
                document.body.appendChild(audioEl);
                remoteAudioEls[peerId] = audioEl;
            }
            audioEl.srcObject = e.streams[0];
        };

        return pc;
    }

    function closePeer(peerId) {
        var pc = peerConnections[peerId];
        if (pc) {
            pc.close();
            delete peerConnections[peerId];
        }
        var audioEl = remoteAudioEls[peerId];
        if (audioEl) {
            audioEl.remove();
            delete remoteAudioEls[peerId];
        }
    }

    async function handleCommand(msg) {
        try {
            switch (msg.cmd) {
                case "init":
                    if (Array.isArray(msg.iceServers) && msg.iceServers.length) {
                        iceServers = msg.iceServers;
                    }
                    send({ evt: "ready" });
                    break;

                case "start-local": {
                    // Confirms the RN -> WebView bridge actually delivered this
                    // command, before we even try getUserMedia — if this line
                    // never shows up in the Metro/logcat output, the problem is
                    // the postMessage bridge itself, not permissions.
                    log("start-local received, calling getUserMedia...");

                    // Re-acquiring the mic too soon after the previous stream
                    // was stopped (leave, or a failed prior join) has been
                    // observed to hang getUserMedia() indefinitely even with
                    // isSecureContext=true and permissions already granted —
                    // give the OS a moment to actually release the hardware.
                    var sinceStop = Date.now() - lastStreamStopAt;
                    if (lastStreamStopAt && sinceStop < MIN_REACQUIRE_GAP_MS) {
                        var waitMs = MIN_REACQUIRE_GAP_MS - sinceStop;
                        log("waiting " + waitMs + "ms before re-acquiring mic (recently stopped)");
                        await new Promise(function (resolve) { setTimeout(resolve, waitMs); });
                    }
                    // Without adb/chrome://inspect access on the test devices,
                    // this is the only window into whether Android WebView
                    // actually trusts our https:// baseUrl trick as a secure
                    // context (required for getUserMedia to exist/work at
                    // all) — logs unconditionally, before the call that might
                    // hang, so it shows up even if getUserMedia never settles.
                    log(
                        "diagnostics: isSecureContext=" + window.isSecureContext +
                        " location=" + location.href +
                        " hasMediaDevices=" + (typeof navigator.mediaDevices) +
                        " hasGetUserMedia=" + (typeof (navigator.mediaDevices && navigator.mediaDevices.getUserMedia))
                    );

                    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
                        send({ evt: "local-stream-error", message: "navigator.mediaDevices.getUserMedia is not available (isSecureContext=" + window.isSecureContext + ") — the WebView does not consider this page a secure context" });
                        break;
                    }

                    // Observed on real devices (both platforms): the *first*
                    // getUserMedia() call in a fresh session can take longer
                    // than a normal permission grant should — likely a slow
                    // first-time native negotiation — while an immediate
                    // second attempt succeeds in well under a second. Rather
                    // than surface a scary error to the user for something
                    // that resolves itself on retry, try up to twice before
                    // giving up. Each attempt still has its own timeout so a
                    // *genuinely* stuck call doesn't hang forever.
                    var attempt = 0;
                    var maxAttempts = 2;
                    var lastError = null;
                    while (attempt < maxAttempts) {
                        attempt++;
                        try {
                            localStream = await Promise.race([
                                navigator.mediaDevices.getUserMedia({ audio: true }),
                                new Promise(function (_, reject) {
                                    setTimeout(function () {
                                        reject(new Error("getUserMedia timed out after 8s (attempt " + attempt + "/" + maxAttempts + ")"));
                                    }, 8000);
                                }),
                            ]);
                            localStream.getAudioTracks().forEach(function (t) { t.enabled = !muted; });
                            send({ evt: "local-stream-ready" });
                            lastError = null;
                            break;
                        } catch (err) {
                            lastError = err;
                            log("getUserMedia attempt " + attempt + "/" + maxAttempts + " failed: " + (err && err.message ? err.message : String(err)));
                        }
                    }
                    if (lastError) {
                        send({ evt: "local-stream-error", message: lastError && lastError.message ? lastError.message : String(lastError) });
                    }
                    break;
                }

                case "create-offer": {
                    var pcOffer = getPeer(msg.peerId);
                    var offer = await pcOffer.createOffer();
                    await pcOffer.setLocalDescription(offer);
                    send({ evt: "local-offer", peerId: msg.peerId, sdp: pcOffer.localDescription.toJSON ? pcOffer.localDescription.toJSON() : { type: pcOffer.localDescription.type, sdp: pcOffer.localDescription.sdp } });
                    break;
                }

                case "set-remote-offer": {
                    var pcAnswer = getPeer(msg.peerId);
                    await pcAnswer.setRemoteDescription(msg.sdp);
                    var answer = await pcAnswer.createAnswer();
                    await pcAnswer.setLocalDescription(answer);
                    send({ evt: "local-answer", peerId: msg.peerId, sdp: pcAnswer.localDescription.toJSON ? pcAnswer.localDescription.toJSON() : { type: pcAnswer.localDescription.type, sdp: pcAnswer.localDescription.sdp } });
                    break;
                }

                case "set-remote-answer": {
                    var pcRemote = peerConnections[msg.peerId];
                    if (pcRemote) await pcRemote.setRemoteDescription(msg.sdp);
                    break;
                }

                case "add-ice-candidate": {
                    var pcIce = peerConnections[msg.peerId];
                    if (pcIce && msg.candidate) {
                        try { await pcIce.addIceCandidate(msg.candidate); } catch (err) { log("addIceCandidate failed: " + err); }
                    }
                    break;
                }

                case "close-peer":
                    closePeer(msg.peerId);
                    break;

                case "set-muted":
                    muted = !!msg.muted;
                    if (localStream) localStream.getAudioTracks().forEach(function (t) { t.enabled = !muted; });
                    break;

                case "set-deafened":
                    deafened = !!msg.deafened;
                    Object.keys(remoteAudioEls).forEach(function (id) { remoteAudioEls[id].muted = deafened; });
                    break;

                case "leave":
                    Object.keys(peerConnections).forEach(closePeer);
                    if (localStream) {
                        localStream.getTracks().forEach(function (t) { t.stop(); });
                        localStream = null;
                        lastStreamStopAt = Date.now();
                    }
                    send({ evt: "left" });
                    break;

                default:
                    log("Unknown command: " + msg.cmd);
            }
        } catch (err) {
            send({ evt: "error", cmd: msg.cmd, message: err && err.message ? err.message : String(err) });
        }
    }

    function onMessage(e) {
        var data = e.data;
        if (typeof data !== "string") return;
        var msg;
        try { msg = JSON.parse(data); } catch (err) { return; }
        handleCommand(msg);
    }

    // react-native-webview delivers postMessage differently per platform —
    // listening on both covers Android and iOS.
    window.addEventListener("message", onMessage);
    document.addEventListener("message", onMessage);

    send({ evt: "engine-loaded" });
})();
</script>
</body>
</html>`;

// Fake https origin so WKWebView/Chromium WebView treat the inline HTML as a
// secure context (required for getUserMedia) without ever making a real
// network request to it.
export const VOICE_ENGINE_BASE_URL = "https://voice-engine.chronixcore.local";
