# Voice Channels & Calls (Mobile)

Documents real-time audio: server voice channels and DM calls (1:1 and group).
Both are plain **WebRTC mesh** — every participant opens a direct peer connection
to every other participant, with the backend only relaying signaling
(offers/answers/ICE candidates) over the shared SignalR hub. No media server
(SFU); this only scales to small groups, which is fine here.

Files: [VoiceContext.js](../src/voice/VoiceContext.js) (server voice channels),
[CallContext.js](../src/voice/CallContext.js) (DM calls),
[voiceEngineHtml.js](../src/voice/voiceEngineHtml.js) (the WebRTC engine),
[rtcUtils.js](../src/voice/rtcUtils.js) (mic permission + TURN credentials),
[CallScreen.js](../src/screens/CallScreen.js) (the active-call UI). Backend hub:
`Backend/ChronixCore/ChronixCore/Hubs/ChatHub.cs`.

## The big difference from desktop: a WebView engine

React Native has **no `getUserMedia`/`RTCPeerConnection`**, and
`react-native-webrtc` would require ejecting from managed Expo. So instead the
actual WebRTC runs inside a **hidden 1×1px `WebView`** — a plain browser engine
that already implements full WebRTC. The native side keeps all the signaling
(SignalR, on the *same* connection PresenceContext already holds) and drives the
engine with small JSON command/event messages over `postMessage`.

```mermaid
flowchart LR
    subgraph Native[React Native side]
        HUB["SignalR hub\n(PresenceContext connection)"]
        CTX["VoiceContext / CallContext"]
    end
    subgraph WV[Hidden WebView engine]
        ENG["getUserMedia + RTCPeerConnection + audio"]
    end
    HUB <-->|"offers/answers/ICE"| CTX
    CTX -->|"cmd: init/start-local/create-offer/... (postMessage)"| ENG
    ENG -->|"evt: local-offer/local-answer/ice-candidate/... (onMessage)"| CTX
```

The engine is loaded with an `https://` `baseUrl` purely so the browser treats it
as a secure context and allows `getUserMedia` — no request is ever made to that
host. The WebView is kept **permanently mounted** (hidden via `opacity:0`, placed
on-screen not off-screen — off-screen WebViews unreliably run their content on
Android) so peer connections survive navigation while a call is active.

> **Android caveat:** inline HTML loads via `loadDataWithBaseURL`, which Chromium
> commits as a `data:` URL, and the browser-side media-permission pipeline
> silently drops the mic request for that scheme → `getUserMedia` hangs forever.
> So on Android the engine must be served from a **real hosted https URL**
> (`ANDROID_VOICE_ENGINE_URL`, currently empty → Android voice hangs until a copy
> is hosted). iOS/WKWebView has no such split and works with inline HTML.

`VoiceContext` and `CallContext` each mount their **own** engine WebView, mirroring
how the desktop keeps `voice.js` and `directmessages.js` separate — they only
share the generic `SendOffer`/`SendAnswer`/`SendIceCandidate` relay and the
[rtcUtils.js](../src/voice/rtcUtils.js) helpers (mic permission +
`GET /voice/turn-credentials`, falling back to Google STUN if TURN can't be
fetched).

## Server voice channels

Joining is direct and un-ringed — tap a voice channel in
[ServerDetailScreen](../src/screens/ServerDetailScreen.js) and you're in. Whoever
is *already* in the channel offers to the newcomer (matching what `ChatHub.cs`
broadcasts):

```mermaid
sequenceDiagram
    participant A as User A (already in)
    participant Hub as ChatHub
    participant B as User B (joining)
    participant Eng as B's WebView engine

    B->>B: requestMicPermission + fetchIceServers
    B->>Eng: cmd:init, cmd:start-local → wait local-stream-ready
    B->>Hub: JoinVoiceChannel(channelId)
    Hub-->>A: UserJoinedVoice { channelId, userId: B }
    A->>Hub: SendOffer(channelId, B, offer)   %% A's engine created it
    Hub-->>B: ReceiveOffer { fromUserId: A, sdpOffer }
    B->>Eng: cmd:set-remote-offer → engine emits local-answer
    B->>Hub: SendAnswer(channelId, A, answer)
    Hub-->>A: ReceiveAnswer { fromUserId: B, sdpAnswer }
    Note over A,B: ICE candidates relay the same way (SendIceCandidate)<br/>Audio then flows peer-to-peer
```

`UpdateVoiceState(channelId, muted, deafened)` broadcasts mute/deafen so every
participant tile reflects it. `leaveVoiceChannel()` invokes `LeaveVoiceChannel`
and tells the engine to drop its peers. Only one voice channel or DM call can be
active at a time — joining voice while in a DM call (or vice-versa) leaves the
other first.

## DM calls (1:1 and group) — the ring-then-mesh pattern

DM calls reuse the exact same offer/answer/ICE relay, but you can't silently
connect someone's mic — so a **ring** precedes the mesh join. Started from the
[ChatScreen](../src/screens/ChatScreen.js) header via
`call.startCall(conversationId, isGroup, memberUserIds, title)`:

```mermaid
flowchart TD
    A["startCall() — caller"] --> B["prepareEngine: mic + init + start-local"]
    B --> C["JoinDmCall(conversationId)"]
    C --> D["RingForCall(targetUserId, conversationId) for each other member"]
    C --> E["navigate('Call') → CallScreen"]
    D --> F["callee: IncomingCallRing → IncomingCallOverlay (app-wide)"]
    F -- Accept --> G["acceptCall: prepareEngine + JoinDmCall"]
    G --> H["UserJoinedDmCall fires for everyone in the group\n→ each creates an offer to the new joiner (reactive mesh)"]
    F -- Decline --> I["EndCall(conversationId, callerUserId)"]
```

Once a ring is accepted, `JoinDmCall`/`UserJoinedDmCall`/`ReceiveOffer` behave
identically to the voice-channel flow — a 1:1 call is just a mesh of one peer, so
there's a single code path for both 1:1 and group.

- An **incoming ring** shows the app-wide `IncomingCallOverlay` (mounted in
  [App.js](../App.js)) no matter which screen is open, and auto-clears after 30s
  (`RING_TIMEOUT_MS`) if unanswered.
- `CallEnded` means "this specific person won't be joining / is leaving", not
  "the call is over" — a group call continues for whoever's left. The call fully
  tears down only once no participants **and** no pending rings remain
  (`teardownIfEmpty`).
- The persistent `ActiveCallBar` above the dock (see
  [OVERVIEW.md](OVERVIEW.md#navigation--the-dock-tab-bar)) keeps the call
  mute/leave controls reachable from every screen; tapping it returns to
  `CallScreen`.

## Mute / deafen

`setMuted`/`setDeafened` update local state + a ref (so async engine callbacks
read the current value), forward a `set-muted`/`set-deafened` command to the
engine, update the self tile, and — for voice channels — broadcast the new state
via `UpdateVoiceState`. DM calls don't broadcast mute state (there's no shared
"channel" roster to update).

## Not implemented on mobile

- **No mid-call escalation** of a 1:1 into a group (the desktop's "invite a
  friend into the call" / `RelocateCall`). Mobile group calls are created up-front
  from a group conversation.
- **Android voice/calls** require a hosted engine URL (see the caveat above)
  before they work end-to-end.
