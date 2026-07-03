import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const FIXTURE_HTML = `
    <div id="voice-call-grid"></div>
    <div id="voice-status-channel"></div>
    <div id="voice-status-bar"></div>
    <div id="voice-call-title-text"></div>
    <div class="chat-area" style="display:flex;"></div>
    <div id="voice-call-area"></div>
    <div class="voice-channel-group" data-voice-channel="general">
        <div class="channel voice"></div>
        <div class="voice-participants"></div>
    </div>
    <div class="voice-channel-group" data-voice-channel="music">
        <div class="channel voice"></div>
        <div class="voice-participants"></div>
    </div>
`;

class FakeRTCPeerConnection {
    constructor(config) {
        this.config = config;
        this.closed = false;
        this.localDescription = null;
        this.remoteDescription = null;
        this.tracks = [];
        this.iceCandidates = [];
        this.onicecandidate = null;
        this.ontrack = null;
    }
    addTrack(track, stream) { this.tracks.push({ track, stream }); }
    createOffer() { return Promise.resolve({ type: "offer", sdp: "fake-offer-sdp" }); }
    createAnswer() { return Promise.resolve({ type: "answer", sdp: "fake-answer-sdp" }); }
    setLocalDescription(desc) { this.localDescription = desc; return Promise.resolve(); }
    setRemoteDescription(desc) { this.remoteDescription = desc; return Promise.resolve(); }
    addIceCandidate(c) { this.iceCandidates.push(c); return Promise.resolve(); }
    close() { this.closed = true; }
}

function makeFakeStream() {
    const track = { kind: "audio", enabled: true, stop: vi.fn() };
    return { _tracks: [track], getTracks() { return this._tracks; }, getAudioTracks() { return this._tracks; } };
}

function makeFakeHub() {
    const handlers = {};
    const hub = {
        state: "Disconnected",
        on: vi.fn((event, cb) => { handlers[event] = cb; }),
        start: vi.fn(async () => { hub.state = "Connected"; }),
        invoke: vi.fn(async () => {}),
    };
    hub.__handlers = handlers;
    return hub;
}

function installSignalR(fakeHub) {
    window.signalR = {
        HubConnectionState: { Connected: "Connected", Disconnected: "Disconnected" },
        HubConnectionBuilder: function () {
            return {
                withUrl: vi.fn().mockReturnThis(),
                withAutomaticReconnect: vi.fn().mockReturnThis(),
                build: vi.fn(() => fakeHub),
            };
        },
    };
}

function loadVoiceModule({ getUserMediaImpl, apiGetImpl } = {}) {
    document.body.innerHTML = FIXTURE_HTML;
    localStorage.clear();
    delete window.signalR;
    delete window.api;
    delete window.ChronixVoice;
    delete window.API_BASE_URL;
    window.API_BASE_URL = "http://localhost/api";

    const fakeHub = makeFakeHub();
    installSignalR(fakeHub);
    window.RTCPeerConnection = FakeRTCPeerConnection;
    Object.defineProperty(window.navigator, "mediaDevices", {
        value: { getUserMedia: getUserMediaImpl || vi.fn().mockResolvedValue(makeFakeStream()) },
        configurable: true,
    });
    window.api = { get: apiGetImpl || vi.fn().mockResolvedValue({ displayName: "Remote User" }) };
    global.alert = vi.fn();

    const modulePath = require.resolve("../js/voice.js");
    delete require.cache[modulePath];
    const mod = require("../js/voice.js");
    mod.__fakeHub = fakeHub;
    return mod;
}

describe("voice.js", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe("refreshIceServers", () => {
        it("adds TURN credentials on top of STUN when the API call succeeds", async () => {
            const { refreshIceServers, getIceServers } = loadVoiceModule({
                apiGetImpl: vi.fn().mockResolvedValue({ urls: "turn:x", username: "u", password: "p" }),
            });

            await refreshIceServers();

            const servers = getIceServers();
            expect(servers).toHaveLength(2);
            expect(servers[1]).toEqual({ urls: "turn:x", username: "u", credential: "p" });
        });

        it("falls back to STUN-only when the API call fails", async () => {
            const { refreshIceServers, getIceServers } = loadVoiceModule({
                apiGetImpl: vi.fn().mockRejectedValue(new Error("offline")),
            });

            await refreshIceServers();

            expect(getIceServers()).toHaveLength(1);
        });
    });

    describe("getHubConnection", () => {
        it("builds the connection once and memoizes it on subsequent calls", () => {
            const { getHubConnection } = loadVoiceModule();
            const first = getHubConnection();
            const second = getHubConnection();
            expect(first).toBe(second);
        });

        it("registers handlers for all the voice hub events", () => {
            const { getHubConnection } = loadVoiceModule();
            const hub = getHubConnection();

            [
                "UserJoinedVoice", "UserLeftVoice", "VoiceStateUpdated",
                "ReceiveOffer", "ReceiveAnswer", "ReceiveIceCandidate",
            ].forEach((event) => expect(hub.__handlers[event]).toBeInstanceOf(Function));
        });
    });

    describe("createPeerConnection", () => {
        it("memoizes one connection per user", () => {
            const { createPeerConnection } = loadVoiceModule();
            const a = createPeerConnection("u1");
            const b = createPeerConnection("u1");
            expect(a).toBe(b);
        });

        it("adds the local stream's tracks when one is active", async () => {
            const { joinVoiceChannel, createPeerConnection } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);

            const pc = createPeerConnection("u2");

            expect(pc.tracks).toHaveLength(1);
        });

        it("creates a remote audio element on track and forwards new ICE candidates over the hub", () => {
            const { createPeerConnection, getHubConnection } = loadVoiceModule();
            const hub = getHubConnection();
            const pc = createPeerConnection("u3");

            pc.ontrack({ streams: [{ fake: "stream" }] });
            const audioEl = document.body.querySelector("audio");
            expect(audioEl).toBeTruthy();
            expect(audioEl.autoplay).toBe(true);
            expect(audioEl.srcObject).toEqual({ fake: "stream" });

            pc.onicecandidate({ candidate: { candidate: "abc" } });
            expect(hub.invoke).toHaveBeenCalledWith("SendIceCandidate", null, "u3", { candidate: "abc" });

            hub.invoke.mockClear();
            pc.onicecandidate({ candidate: null });
            expect(hub.invoke).not.toHaveBeenCalled();
        });
    });

    describe("negotiate", () => {
        it("creates and sends an SDP offer over the hub", async () => {
            const { createPeerConnection, negotiate, getHubConnection } = loadVoiceModule();
            const hub = getHubConnection();
            const pc = createPeerConnection("u4");

            await negotiate(pc, "u4");

            expect(pc.localDescription).toEqual({ type: "offer", sdp: "fake-offer-sdp" });
            expect(hub.invoke).toHaveBeenCalledWith("SendOffer", null, "u4", { type: "offer", sdp: "fake-offer-sdp" });
        });
    });

    describe("closePeerConnection", () => {
        it("closes and forgets the connection, and removes its audio element", () => {
            const { createPeerConnection, closePeerConnection, peerConnections, remoteAudioEls } = loadVoiceModule();
            const pc = createPeerConnection("u5");
            pc.ontrack({ streams: [{}] });
            expect(remoteAudioEls["u5"]).toBeTruthy();

            closePeerConnection("u5");

            expect(pc.closed).toBe(true);
            expect(peerConnections["u5"]).toBeUndefined();
            expect(remoteAudioEls["u5"]).toBeUndefined();
            expect(document.body.querySelector("audio")).toBeNull();
        });

        it("does nothing for a user with no connection", () => {
            const { closePeerConnection } = loadVoiceModule();
            expect(() => closePeerConnection("ghost")).not.toThrow();
        });
    });

    describe("addRemoteParticipant / removeRemoteParticipant", () => {
        it("looks up the display name via the API and renders the grid", async () => {
            const { addRemoteParticipant } = loadVoiceModule({
                apiGetImpl: vi.fn().mockResolvedValue({ displayName: "Mira" }),
            });

            await addRemoteParticipant("u6");

            expect(document.getElementById("voice-call-grid").textContent).toContain("Mira");
        });

        it("falls back to a generic name when the lookup fails", async () => {
            const { addRemoteParticipant } = loadVoiceModule({
                apiGetImpl: vi.fn().mockRejectedValue(new Error("offline")),
            });

            await addRemoteParticipant("u7");

            expect(document.getElementById("voice-call-grid").textContent).toContain("User u7");
        });

        it("does not re-fetch when the participant is already known", async () => {
            const apiGet = vi.fn().mockResolvedValue({ displayName: "Mira" });
            const { addRemoteParticipant } = loadVoiceModule({ apiGetImpl: apiGet });

            await addRemoteParticipant("u8");
            await addRemoteParticipant("u8");

            expect(apiGet).toHaveBeenCalledTimes(1);
        });

        it("removes a participant and re-renders", async () => {
            const { addRemoteParticipant, removeRemoteParticipant } = loadVoiceModule();
            await addRemoteParticipant("u9");

            removeRemoteParticipant("u9");

            expect(document.getElementById("voice-call-grid").textContent).not.toContain("Remote User");
        });
    });

    describe("renderVoiceCallUI", () => {
        it("does nothing when the grid isn't present", () => {
            const { renderVoiceCallUI } = loadVoiceModule();
            document.getElementById("voice-call-grid").remove();
            expect(() => renderVoiceCallUI()).not.toThrow();
        });

        it("shows You / Muted / Speaking status per participant", async () => {
            const { voiceParticipants, renderVoiceCallUI } = loadVoiceModule();
            voiceParticipants.self = { name: "Me", muted: false, deafened: false, self: true };
            voiceParticipants.other = { name: "Other", muted: true, deafened: false, self: false };

            renderVoiceCallUI();

            const tiles = document.querySelectorAll(".voice-call-tile");
            expect(tiles).toHaveLength(2);
            expect(tiles[0].textContent).toContain("You");
            expect(tiles[1].textContent).toContain("Muted");
        });

        it("escapes HTML-unsafe characters in participant names", () => {
            const { voiceParticipants, renderVoiceCallUI } = loadVoiceModule();
            voiceParticipants.x = { name: "<script>&Bad</script>", muted: false, deafened: false, self: false };

            renderVoiceCallUI();

            const tile = document.querySelector(".voice-call-tile");
            expect(tile.querySelector("script")).toBeNull();
            expect(tile.textContent).toContain("<script>&Bad</script>");
        });

        it("marks only the active channel group as connected and fills its participant list", async () => {
            const { joinVoiceChannel, renderVoiceCallUI } = loadVoiceModule();
            await joinVoiceChannel("music", "Music", false);

            renderVoiceCallUI();

            const active = document.querySelector('.voice-channel-group[data-voice-channel="music"]');
            const inactive = document.querySelector('.voice-channel-group[data-voice-channel="general"]');
            expect(active.querySelector(".channel.voice").classList.contains("connected")).toBe(true);
            expect(active.querySelector(".voice-participants").children.length).toBeGreaterThan(0);
            expect(inactive.querySelector(".channel.voice").classList.contains("connected")).toBe(false);
            expect(inactive.querySelector(".voice-participants").children.length).toBe(0);
        });
    });

    describe("joinVoiceChannel", () => {
        it("does nothing when the channel is locked", async () => {
            const getUserMedia = vi.fn();
            const { joinVoiceChannel } = loadVoiceModule({ getUserMediaImpl: getUserMedia });

            await joinVoiceChannel("general", "General", true);

            expect(getUserMedia).not.toHaveBeenCalled();
        });

        it("does nothing when already in the requested channel", async () => {
            const { joinVoiceChannel, getHubConnection } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);
            const hub = getHubConnection();
            hub.invoke.mockClear();

            await joinVoiceChannel("general", "General", false);

            expect(hub.invoke).not.toHaveBeenCalledWith("JoinVoiceChannel", "general");
        });

        it("leaves the current channel before joining a different one", async () => {
            const { joinVoiceChannel, getCurrentVoiceChannelId } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);

            await joinVoiceChannel("music", "Music", false);

            expect(getCurrentVoiceChannelId()).toBe("music");
        });

        it("alerts and aborts when the microphone can't be accessed", async () => {
            const { joinVoiceChannel, getCurrentVoiceChannelId } = loadVoiceModule({
                getUserMediaImpl: vi.fn().mockRejectedValue(new Error("denied")),
            });

            await joinVoiceChannel("general", "General", false);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("denied"));
            expect(getCurrentVoiceChannelId()).toBeNull();
        });

        it("starts the hub connection, joins, and updates the UI on success", async () => {
            const { joinVoiceChannel, getHubConnection, getCurrentVoiceChannelId } = loadVoiceModule();
            const hub = getHubConnection();

            await joinVoiceChannel("general", "General Voice", false);

            expect(hub.start).toHaveBeenCalled();
            expect(hub.invoke).toHaveBeenCalledWith("JoinVoiceChannel", "general");
            expect(getCurrentVoiceChannelId()).toBe("general");
            expect(document.getElementById("voice-status-channel").textContent).toBe("General Voice");
            expect(document.getElementById("voice-status-bar").classList.contains("active")).toBe(true);
            expect(document.getElementById("voice-call-title-text").textContent).toBe("General Voice");
            expect(document.querySelector(".chat-area").style.display).toBe("none");
            expect(document.getElementById("voice-call-area").classList.contains("active")).toBe(true);
        });

        it("does not restart an already-connected hub", async () => {
            const { joinVoiceChannel, getHubConnection, leaveVoiceChannel } = loadVoiceModule();
            const hub = getHubConnection();
            await joinVoiceChannel("general", "General", false);
            await leaveVoiceChannel(false);
            hub.start.mockClear();

            await joinVoiceChannel("music", "Music", false);

            expect(hub.start).not.toHaveBeenCalled();
        });

        it("rolls back and alerts when the server rejects the join", async () => {
            const { joinVoiceChannel, getHubConnection, getCurrentVoiceChannelId, getLocalStream } = loadVoiceModule();
            const hub = getHubConnection();
            hub.invoke.mockRejectedValueOnce(new Error("full"));

            await joinVoiceChannel("general", "General", false);

            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("full"));
            expect(getCurrentVoiceChannelId()).toBeNull();
            expect(getLocalStream()).toBeNull();
        });
    });

    describe("leaveVoiceChannel", () => {
        it("does nothing when not currently in a channel", async () => {
            const { leaveVoiceChannel, getHubConnection } = loadVoiceModule();
            const hub = getHubConnection();

            await leaveVoiceChannel();

            expect(hub.invoke).not.toHaveBeenCalled();
        });

        it("tells the hub, tears down peer connections, stops tracks, and hides the UI", async () => {
            const { joinVoiceChannel, leaveVoiceChannel, getHubConnection, createPeerConnection, getCurrentVoiceChannelId, getLocalStream } = loadVoiceModule();
            const hub = getHubConnection();
            await joinVoiceChannel("general", "General", false);
            const stream = getLocalStream();
            const pc = createPeerConnection("peer1");

            await leaveVoiceChannel();

            expect(hub.invoke).toHaveBeenCalledWith("LeaveVoiceChannel", "general");
            expect(pc.closed).toBe(true);
            expect(stream.getTracks()[0].stop).toHaveBeenCalled();
            expect(getCurrentVoiceChannelId()).toBeNull();
            expect(document.getElementById("voice-status-bar").classList.contains("active")).toBe(false);
            expect(document.getElementById("voice-call-area").classList.contains("active")).toBe(false);
            expect(document.querySelector(".chat-area").style.display).toBe("flex");
        });

        it("leaves the voice state without touching the UI when hideUI is false", async () => {
            const { joinVoiceChannel, leaveVoiceChannel } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);
            document.getElementById("voice-status-bar").classList.add("active");

            await leaveVoiceChannel(false);

            expect(document.getElementById("voice-status-bar").classList.contains("active")).toBe(true);
        });
    });

    describe("setVoiceMuted / setVoiceDeafened", () => {
        it("disables local audio tracks and updates the hub when muting", async () => {
            const { joinVoiceChannel, setVoiceMuted, getHubConnection, getLocalStream, voiceParticipants } = loadVoiceModule();
            const hub = getHubConnection();
            await joinVoiceChannel("general", "General", false);

            setVoiceMuted(true);

            expect(getLocalStream().getAudioTracks()[0].enabled).toBe(false);
            expect(voiceParticipants.self.muted).toBe(true);
            expect(hub.invoke).toHaveBeenCalledWith("UpdateVoiceState", "general", true, false);
        });

        it("mutes remote audio elements and updates the hub when deafening", async () => {
            const { joinVoiceChannel, setVoiceDeafened, createPeerConnection, getHubConnection, remoteAudioEls } = loadVoiceModule();
            const hub = getHubConnection();
            await joinVoiceChannel("general", "General", false);
            const pc = createPeerConnection("peer2");
            pc.ontrack({ streams: [{}] });

            setVoiceDeafened(true);

            expect(remoteAudioEls["peer2"].muted).toBe(true);
            expect(hub.invoke).toHaveBeenCalledWith("UpdateVoiceState", "general", false, true);
        });

        it("does not talk to the hub when not currently in a channel", () => {
            const { setVoiceMuted, getHubConnection } = loadVoiceModule();
            const hub = getHubConnection();

            setVoiceMuted(true);

            expect(hub.invoke).not.toHaveBeenCalled();
        });
    });

    describe("cross-frame message handling", () => {
        it("does not throw when the message has no data", () => {
            loadVoiceModule();
            expect(() => window.dispatchEvent(new MessageEvent("message", {}))).not.toThrow();
        });

        it("leaves the voice channel on shell-leave-voice", async () => {
            const { joinVoiceChannel, getCurrentVoiceChannelId } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);

            window.dispatchEvent(new MessageEvent("message", { data: { type: "shell-leave-voice" } }));
            await vi.waitFor(() => expect(getCurrentVoiceChannelId()).toBeNull());
        });

        it("applies mute/deafen state from shell-set-muted / shell-set-deafened", async () => {
            const { joinVoiceChannel, getVoiceMuted, getVoiceDeafened } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);

            window.dispatchEvent(new MessageEvent("message", { data: { type: "shell-set-muted", muted: true } }));
            window.dispatchEvent(new MessageEvent("message", { data: { type: "shell-set-deafened", deafened: true } }));

            expect(getVoiceMuted()).toBe(true);
            expect(getVoiceDeafened()).toBe(true);
        });
    });

    describe("window.ChronixVoice", () => {
        it("reports isActive() based on the current voice channel", async () => {
            const { joinVoiceChannel } = loadVoiceModule();
            expect(window.ChronixVoice.isActive()).toBe(false);

            await joinVoiceChannel("general", "General", false);

            expect(window.ChronixVoice.isActive()).toBe(true);
        });

        it("delegates leave() to leaveVoiceChannel", async () => {
            const { joinVoiceChannel, getCurrentVoiceChannelId } = loadVoiceModule();
            await joinVoiceChannel("general", "General", false);

            await window.ChronixVoice.leave();

            expect(getCurrentVoiceChannelId()).toBeNull();
        });
    });
});
