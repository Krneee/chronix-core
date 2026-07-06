const HUB_URL = API_BASE_URL.replace(/\/api$/, "") + "/hubs/chat";
const STUN_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];

let iceServers = STUN_SERVERS;

// Fetches short-lived TURN credentials from the backend so the shared secret
// never has to live in the frontend. Falls back to STUN-only if it's unavailable.
async function refreshIceServers() {
    try {
        const creds = await api.get("/voice/turn-credentials");
        iceServers = [
            ...STUN_SERVERS,
            { urls: creds.urls, username: creds.username, credential: creds.password },
        ];
    } catch (err) {
        iceServers = STUN_SERVERS;
    }
}

let hubConnection = null;
let localStream = null;
let currentVoiceChannelId = null;
let voiceMuted = false;
let voiceDeafened = false;

const peerConnections = {}; // userId -> RTCPeerConnection
const remoteAudioEls = {}; // userId -> <audio>
const voiceParticipants = {}; // userId -> { name, muted, deafened, self }

function getHubConnection() {
    if (hubConnection) return hubConnection;

    hubConnection = new signalR.HubConnectionBuilder()
        .withUrl(HUB_URL, { accessTokenFactory: () => localStorage.getItem("chronix_token") })
        .withAutomaticReconnect()
        .build();

    hubConnection.on("UserJoinedVoice", async ({ channelId, userId }) => {
        if (channelId !== currentVoiceChannelId || !userId) return;
        const pc = createPeerConnection(userId);
        await negotiate(pc, userId);
        addRemoteParticipant(userId);
    });

    hubConnection.on("UserLeftVoice", ({ channelId, userId }) => {
        if (channelId !== currentVoiceChannelId) return;
        closePeerConnection(userId);
        removeRemoteParticipant(userId);
    });

    hubConnection.on("VoiceStateUpdated", ({ userId, isMuted, isDeafened }) => {
        if (!voiceParticipants[userId]) return;
        voiceParticipants[userId].muted = isMuted;
        voiceParticipants[userId].deafened = isDeafened;
        renderVoiceCallUI();
    });

    hubConnection.on("ReceiveOffer", async ({ fromUserId, sdpOffer }) => {
        const pc = createPeerConnection(fromUserId);
        await pc.setRemoteDescription(sdpOffer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await hubConnection.invoke("SendAnswer", currentVoiceChannelId, fromUserId, answer);
        addRemoteParticipant(fromUserId);
    });

    hubConnection.on("ReceiveAnswer", async ({ fromUserId, sdpAnswer }) => {
        const pc = peerConnections[fromUserId];
        if (pc) await pc.setRemoteDescription(sdpAnswer);
    });

    hubConnection.on("ReceiveIceCandidate", async ({ fromUserId, candidate }) => {
        const pc = peerConnections[fromUserId];
        if (pc && candidate) await pc.addIceCandidate(candidate);
    });

    return hubConnection;
}

function createPeerConnection(userId) {
    if (peerConnections[userId]) return peerConnections[userId];

    const pc = new RTCPeerConnection({ iceServers });
    peerConnections[userId] = pc;

    if (localStream) {
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    pc.onicecandidate = (e) => {
        if (e.candidate) {
            hubConnection.invoke("SendIceCandidate", currentVoiceChannelId, userId, e.candidate);
        }
    };

    pc.ontrack = (e) => {
        let audioEl = remoteAudioEls[userId];
        if (!audioEl) {
            audioEl = document.createElement("audio");
            audioEl.autoplay = true;
            audioEl.muted = voiceDeafened;
            document.body.appendChild(audioEl);
            remoteAudioEls[userId] = audioEl;
        }
        audioEl.srcObject = e.streams[0];
    };

    return pc;
}

async function negotiate(pc, userId) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await hubConnection.invoke("SendOffer", currentVoiceChannelId, userId, offer);
}

function closePeerConnection(userId) {
    const pc = peerConnections[userId];
    if (pc) {
        pc.close();
        delete peerConnections[userId];
    }
    const audioEl = remoteAudioEls[userId];
    if (audioEl) {
        audioEl.remove();
        delete remoteAudioEls[userId];
    }
}

async function addRemoteParticipant(userId) {
    if (voiceParticipants[userId]) return;
    let name = `User ${userId}`;
    try {
        const user = await api.get(`/users/${userId}`);
        name = user.displayName || user.username;
    } catch (err) {
        // Keep the fallback name if the lookup fails
    }
    voiceParticipants[userId] = { name, muted: false, deafened: false, self: false };
    renderVoiceCallUI();
}

function removeRemoteParticipant(userId) {
    delete voiceParticipants[userId];
    renderVoiceCallUI();
}

function renderVoiceCallUI() {
    const grid = document.getElementById("voice-call-grid");
    if (!grid) return;

    grid.innerHTML = "";
    Object.values(voiceParticipants).forEach((p) => {
        const safeName = (p.name || "?").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const tile = document.createElement("div");
        tile.className = "voice-call-tile";
        tile.innerHTML = `
            <div class="avatar" data-color="1">${safeName.slice(0, 1).toUpperCase()}</div>
            <div class="name">${safeName}</div>
            <div class="voice-tile-status">${p.self ? "You" : p.muted ? "Muted" : "Speaking..."}</div>
        `;
        grid.appendChild(tile);
    });

    document.querySelectorAll(".voice-channel-group").forEach((group) => {
        const channelEl = group.querySelector(".channel.voice");
        const participantsEl = group.querySelector(".voice-participants");
        const isActive = group.dataset.voiceChannel === currentVoiceChannelId;

        channelEl.classList.toggle("connected", isActive);
        participantsEl.innerHTML = "";

        if (!isActive) return;

        Object.values(voiceParticipants).forEach((p) => {
            const safeName = (p.name || "?").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            const row = document.createElement("div");
            row.className = "voice-participant";
            row.innerHTML = `<div class="avatar" data-color="1">${safeName.slice(0, 1).toUpperCase()}</div><span>${safeName}</span>`;
            participantsEl.appendChild(row);
        });
    });
}

async function joinVoiceChannel(channelId, channelName, locked) {
    if (locked) return;
    if (currentVoiceChannelId === channelId) return;
    if (currentVoiceChannelId) await leaveVoiceChannel(false);

    try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
        alert(`Could not access your microphone: ${err.message}`);
        return;
    }

    await refreshIceServers();

    const conn = getHubConnection();
    if (conn.state !== signalR.HubConnectionState.Connected) {
        await conn.start();
    }

    const user = JSON.parse(localStorage.getItem("chronix_user") || "null");
    const selfName = user ? (user.displayName || user.username) : "You";
    voiceParticipants.self = { name: selfName, muted: voiceMuted, deafened: voiceDeafened, self: true };

    try {
        currentVoiceChannelId = channelId;
        await conn.invoke("JoinVoiceChannel", channelId);
    } catch (err) {
        currentVoiceChannelId = null;
        delete voiceParticipants.self;
        localStream.getTracks().forEach((t) => t.stop());
        localStream = null;
        alert(`Could not join voice channel: ${err.message}`);
        return;
    }

    document.getElementById("voice-status-channel").textContent = channelName;
    document.getElementById("voice-status-bar").classList.add("active");
    document.getElementById("voice-call-title-text").textContent = channelName;
    document.querySelector(".chat-area").style.display = "none";
    document.getElementById("voice-call-area").classList.add("active");
    renderVoiceCallUI();
    window.parent.postMessage({ type: 'voice-joined', channelName }, '*');
}

async function leaveVoiceChannel(hideUI = true) {
    if (!currentVoiceChannelId) return;

    if (hubConnection && hubConnection.state === signalR.HubConnectionState.Connected) {
        await hubConnection.invoke("LeaveVoiceChannel", currentVoiceChannelId);
    }

    Object.keys(peerConnections).forEach(closePeerConnection);

    if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
        localStream = null;
    }

    Object.keys(voiceParticipants).forEach((key) => delete voiceParticipants[key]);
    currentVoiceChannelId = null;

    if (hideUI) {
        document.getElementById("voice-status-bar").classList.remove("active");
        document.getElementById("voice-call-area").classList.remove("active");
        document.querySelector(".chat-area").style.display = "flex";
    }
    window.parent.postMessage({ type: 'voice-left' }, '*');
    renderVoiceCallUI();
}

function setVoiceMuted(muted) {
    voiceMuted = muted;
    if (localStream) localStream.getAudioTracks().forEach((t) => (t.enabled = !muted));
    if (voiceParticipants.self) voiceParticipants.self.muted = muted;
    if (currentVoiceChannelId && hubConnection) {
        hubConnection.invoke("UpdateVoiceState", currentVoiceChannelId, voiceMuted, voiceDeafened);
    }
    renderVoiceCallUI();
}

function setVoiceDeafened(deafened) {
    voiceDeafened = deafened;
    Object.values(remoteAudioEls).forEach((el) => (el.muted = deafened));
    if (voiceParticipants.self) voiceParticipants.self.deafened = deafened;
    if (currentVoiceChannelId && hubConnection) {
        hubConnection.invoke("UpdateVoiceState", currentVoiceChannelId, voiceMuted, voiceDeafened);
    }
    renderVoiceCallUI();
}

window.ChronixVoice = {
    isActive: () => !!currentVoiceChannelId,
    leave: leaveVoiceChannel,
};

window.addEventListener('message', ({ data }) => {
    if (!data) return;
    if (data.type === 'shell-leave-voice') leaveVoiceChannel();
    if (data.type === 'shell-set-muted') setVoiceMuted(data.muted);
    if (data.type === 'shell-set-deafened') setVoiceDeafened(data.deafened);
});

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        refreshIceServers, getHubConnection, createPeerConnection, negotiate, closePeerConnection,
        addRemoteParticipant, removeRemoteParticipant, renderVoiceCallUI,
        joinVoiceChannel, leaveVoiceChannel, setVoiceMuted, setVoiceDeafened,
        peerConnections, remoteAudioEls, voiceParticipants,
        getCurrentVoiceChannelId: () => currentVoiceChannelId,
        getIceServers: () => iceServers,
        getLocalStream: () => localStream,
        getVoiceMuted: () => voiceMuted,
        getVoiceDeafened: () => voiceDeafened,
    };
}
