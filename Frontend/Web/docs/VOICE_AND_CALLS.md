# Voice Channels & Calls (Frontend)

Documents real-time audio: server voice channels and DM calls (1:1 and
group). Both are plain **WebRTC mesh**: every participant opens a direct
peer connection to every other participant, with the backend only relaying
signaling messages (offers/answers/ICE candidates) over SignalR. There's no
media server (SFU); this only scales to small groups, which is fine for
this app's use case. This part of the app needs nothing Electron-specific
(same `RTCPeerConnection`/`getUserMedia` APIs in a browser tab), so
[voice.js](../app/js/voice.js), [callui.js](../app/js/callui.js), and the
call-related code in [directmessages.js](../app/js/directmessages.js) are
byte-for-byte identical to Windows'.

Files: [voice.js](../app/js/voice.js) (server voice channels),
[directmessages.js](../app/js/directmessages.js) (DM calls),
[callui.js](../app/js/callui.js) (shared incoming-call UI), backend hub:
`Backend/ChronixCore/ChronixCore/Hubs/ChatHub.cs`.

## Server voice channels

Joining is a direct, un-ringed action: no invite/accept, you just click a
voice channel and you're in.

```mermaid
sequenceDiagram
    participant A as User A (already in the channel)
    participant Hub as ChatHub
    participant B as User B (joining)

    B->>Hub: JoinVoiceChannel(channelId)
    Hub-->>A: UserJoinedVoice { channelId, userId: B }
    A->>A: createPeerConnection(B), negotiate() then createOffer
    A->>Hub: SendOffer(channelId, B, offer)
    Hub-->>B: ReceiveOffer { fromUserId: A, sdpOffer }
    B->>B: createPeerConnection(A), setRemoteDescription, createAnswer
    B->>Hub: SendAnswer(channelId, A, answer)
    Hub-->>A: ReceiveAnswer { fromUserId: B, sdpAnswer }
    Note over A,B: ICE candidates exchange the same way via SendIceCandidate.<br/>Audio then flows directly peer-to-peer, SignalR is done.
```

Every *existing* participant reacts to `UserJoinedVoice` by initiating a
connection to the newcomer, so with N people already in a channel, the
(N+1)th joiner ends up with N inbound offers to answer. `UpdateVoiceState`
broadcasts mute/deafen so everyone's tile reflects it live.
TURN credentials (`GET /voice/turn-credentials`) are fetched before joining so
calls still connect across restrictive NATs, not just STUN. This matters
somewhat more for the Web app than Windows, since a browser tab is more
likely to be running behind a stricter/shared network than a desktop client.

## DM calls (1:1 and group): the ring-then-mesh pattern

DM calls reuse the exact same offer/answer/ICE relay methods as voice
channels, but **can't** just auto-join a call group the way a voice channel
does: you can't have someone's microphone silently connect without them
accepting. So there's an extra step in front of the mesh join: a *ring*.

```mermaid
flowchart TD
    A["startCall(), run by the caller"] --> B["JoinDmCall(conversationId)<br/>(joins the call's SignalR group, alone so far)"]
    B --> C["RingForCall(targetUserId, conversationId)<br/>for every other conversation member"]
    C --> D["callee: IncomingCallRing event<br/>shows accept/decline prompt"]
    D -- Accept --> E["callee: JoinDmCall(conversationId)"]
    E --> F["UserJoinedDmCall fires for everyone already in the group<br/>each sends an offer to the new joiner (same reactive mesh as voice channels)"]
    D -- Decline --> G["EndCall(conversationId, callerUserId)"]
    G --> H["caller: CallEnded, remove from pending rings<br/>(if nobody's left connected/pending, tear the call down)"]
```

Once a ring is accepted, `JoinDmCall`/`UserJoinedDmCall`/`ReceiveOffer` behave
*identically* to the voice-channel flow above: a 1:1 call is just a mesh of
one peer, so there's a single code path (`callPeers` map keyed by userId) for
both 1:1 and group DM calls, no special-casing by participant count.

`CallEnded` is deliberately generic: it means "this specific person won't be
joining/is leaving", not "the call is over". A group call keeps going for
whoever's left. The call only fully tears down once both `callPeers` and
`callPendingRings` are empty.

## Escalating a 1:1 call into a group call

Clicking "invite a friend" (<img src="../../../docs/icons/plus.svg" width="14" height="14" alt="plus icon" />) in the call bar behaves differently depending
on what you're already in:

```mermaid
flowchart TD
    A[Invite friend X during an active call] --> B{"Current conversation is already a group?"}
    B -- yes --> C["POST /dm/conversations/id/members with userId: X<br/>(add to the existing group)"]
    C --> D["RingForCall(X, conversationId)"]
    B -- no, it's a 1:1 --> E["POST /dm/conversations with isGroup: true,<br/>memberIds = everyone currently in the call, plus X"]
    E --> F["RelocateCall(existing participant, oldConversationId, newConversationId)<br/>for every participant already connected/pending"]
    F --> G["Each of them: close old peers, LeaveDmCall(old), JoinDmCall(new)<br/>(mesh re-establishes itself reactively, same as a fresh join)"]
    G --> H["RingForCall(X, newConversationId)"]
```

The escalation deliberately does a full tear-down/rejoin for the *existing*
participants rather than trying to preserve their live peer connection under
the new conversation id. Mesh reconnection is fast enough (well under a
second) that this is much simpler and more robust than special-casing "keep
this one connection alive while relabeling everything else". `X` sees a
completely normal incoming-call ring for the new group conversation.

## Ringing while on the server view

If a DM call comes in while the user is on the server view (`index.html`),
`renderer.js` shows the same ringing card via
[callui.js](../app/js/callui.js). Accepting there can't actually join the
call (the WebRTC/mesh machinery only exists in `directmessages.js`), so it
stashes `{ conversationId, fromUserId }` in `sessionStorage` and navigates to
the DM page, which picks it up on load (`consumeForwardedCall()`) and calls
`acceptCall()` immediately.

## Shared incoming-call UI

[callui.js](../app/js/callui.js) is a small, dependency-free module
(`window.ChronixCallUI`) used by both `renderer.js` and
`directmessages.js`. It builds its own overlay, injects its own
`<style>` tag lazily, and plays a ringtone from `Frontend/Tunes/` (falling
back to a synthesized Web Audio beep if that file can't load). It only knows
about `showIncoming({ name, avatarUrl, onAccept, onDecline })` /
`hideIncoming()`, it has no idea whether the call is 1:1, group, or coming
from a voice channel.

## Persistent call bar across navigation

Because DMs/settings open in `shell.html`'s overlay iframe on top of the main
frame, a call started before navigating away needs to survive it. `voice.js`
and the DM call code `postMessage` their state
(`voice-joined`/`voice-left`/`dm-call-active`/`dm-call-ended`) up to
`shell.js`, which renders a persistent mute/leave bar above both iframes. See
[OVERVIEW.md](OVERVIEW.md#shell-architecture) for the shell architecture this
depends on, identical to Windows except `shell.html` has no titlebar to
render alongside that bar.
