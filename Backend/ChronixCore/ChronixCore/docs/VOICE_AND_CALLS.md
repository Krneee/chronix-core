# Realtime Hub: Presence, Voice & Calls (Backend)

Documents [ChatHub.cs](../Hubs/ChatHub.cs) — the single SignalR hub that carries
*everything* real-time — plus [VoiceController.cs](../Controllers/VoiceController.cs)
(TURN credentials). Messaging/typing pushes are covered in
[DIRECT_MESSAGES.md](DIRECT_MESSAGES.md); this file focuses on presence and the
voice/call signaling.

The backend is **only a signaling relay** for voice and calls. It never touches
audio — WebRTC media flows peer-to-peer (a mesh: every participant connects
directly to every other). The hub just forwards SDP offers/answers and ICE
candidates between clients, and tracks who's in what so it can clean up on
disconnect.

## Connection, auth & user identity

`[Authorize]` protects the whole hub. Because the app disables inbound claim
mapping, the user id lives in the `sub` claim, surfaced two ways (both set up in
[Program.cs](../Program.cs), see [AUTHENTICATION.md](AUTHENTICATION.md)):

- `Context.UserIdentifier` ← [SubUserIdProvider](../Services/SubUserIdProvider.cs)
  reads `sub`, so `Clients.User(id)` targets the right person — this is what
  makes all the per-user signaling below actually reach its target.
- `access_token` query-string handling, since WebSockets can't send an auth
  header.

## Presence (automatic online/offline)

The hub reference-counts connections per user (`_online`), so multiple
tabs/devices don't flip someone offline prematurely:

```mermaid
flowchart TD
    A[OnConnectedAsync] --> B["_online[user]++"]
    B --> C{first connection?}
    C -- yes --> D["status = Online → broadcast PresenceChanged to all"]
    E["UpdatePresence(status)"] --> F["set status (Online/Idle/DoNotDisturb/Offline) → broadcast"]
    G[OnDisconnectedAsync] --> H["_online[user]--"]
    H --> I{last connection?}
    I -- yes --> J["status = Offline → broadcast PresenceChanged"]
```

`UpdatePresence` is client-driven (manual status pick, or idle/active detection);
`PresenceChanged` goes to `Clients.All`.

## Groups: channels, conversations, voice, calls

The hub uses four **prefixed** group namespaces so ids never collide (a channel
and a conversation could both be "5"):

| Purpose | Group key | Join method (membership-checked) |
|---|---|---|
| text channel | `{channelId}` | `JoinChannel` |
| DM conversation | `dm-{conversationId}` | `JoinConversation` |
| voice channel | `voice_{channelId}` | `JoinVoiceChannel` |
| DM call | `dmcall_{conversationId}` | `JoinDmCall` |

Every join verifies the caller is actually a server member / conversation member
before adding them to the group.

## Voice channels — join is un-ringed

Whoever is **already** in the channel offers to the newcomer (this matches what
the hub broadcasts, even though some older code comments describe it the other
way around):

```mermaid
sequenceDiagram
    participant A as User A (already in)
    participant Hub as ChatHub
    participant B as User B (joining)

    B->>Hub: JoinVoiceChannel(channelId)
    Hub->>Hub: _voiceConnections[connId] = channelId; add to voice_ group
    Hub-->>A: UserJoinedVoice { channelId, userId: B }
    A->>Hub: SendOffer(channelId, B, sdpOffer)
    Hub-->>B: ReceiveOffer { fromUserId: A, sdpOffer }
    B->>Hub: SendAnswer(channelId, A, sdpAnswer)
    Hub-->>A: ReceiveAnswer { fromUserId: B, sdpAnswer }
    Note over A,B: SendIceCandidate ⇄ ReceiveIceCandidate until connected<br/>then audio is peer-to-peer, hub is done
```

`UpdateVoiceState(channelId, muted, deafened)` re-broadcasts mute/deafen to the
group (`VoiceStateUpdated`). `LeaveVoiceChannel` and, as a safety net,
`OnDisconnectedAsync` both emit `UserLeftVoice` so the UI stays in sync on a
crash/tab-close.

## DM calls — ring, then mesh

A voice channel auto-connects; a DM call can't silently connect someone's mic, so
there's an explicit **ring** before anyone joins the signaling group:

```mermaid
sequenceDiagram
    participant Caller
    participant Hub as ChatHub
    participant Callee

    Caller->>Hub: JoinDmCall(conversationId)   %% alone so far
    Caller->>Hub: RingForCall(calleeUserId, conversationId)
    Hub-->>Callee: IncomingCallRing { conversationId, fromUserId }
    alt accept
        Callee->>Hub: JoinDmCall(conversationId)
        Hub-->>Caller: UserJoinedDmCall { conversationId, userId: Callee }
        Note over Caller,Callee: everyone already in the group offers to the new joiner<br/>via the SAME SendOffer/SendAnswer/SendIceCandidate relay
    else decline / hang up
        Callee->>Hub: EndCall(conversationId, callerUserId)
        Hub-->>Caller: CallEnded { channelId, fromUserId }
    end
```

Once accepted, the mesh setup is byte-for-byte the same relay as voice channels —
`SendOffer`/`SendAnswer`/`SendIceCandidate` are shared by both. A 1:1 call is
just a one-peer mesh, so there's no special-casing by participant count.

- **`RingForCall`** also invites one more person into an ongoing/new **group**
  call (add them as a conversation member first, then ring them).
- **`RelocateCall`** supports escalating a 1:1 into a group: it tells existing
  participants (`CallRelocated`) to leave the old call group and rejoin under the
  new `conversationId`.
- **`EndCall`** is generic ("this person won't be joining / is leaving"), not
  "the call is over" — a group call continues for whoever remains.
- `LeaveDmCall` + `OnDisconnectedAsync` emit `UserLeftDmCall` so departures
  (including crashes) propagate.

## Disconnect cleanup

`OnDisconnectedAsync` is the safety net for browser-close/network-drop/crash: it
removes the connection from `_voiceConnections`/`_dmCallConnections` (emitting the
right "left" event to each group) and decrements presence, marking the user
offline when their last connection closes.

## TURN credentials ([VoiceController](../Controllers/VoiceController.cs))

`GET /api/voice/turn-credentials` (authenticated) mints **short-lived** TURN
credentials using coturn's `use-auth-secret` scheme — an expiry timestamp as the
username and `HMAC-SHA1(secret, username)` as the password — so the shared TURN
secret never ships to the client. It returns both UDP and `?transport=tcp` URLs
so a client behind a UDP-blocking carrier/CGNAT can still relay over TCP. Returns
503 if `Turn:Secret` isn't configured, and clients fall back to public STUN.

## Known gaps / notes

- **Mesh only, no SFU** — fine for small groups; audio scales O(n²) in
  connections, so this isn't meant for large rooms.
- The hub doesn't persist any call/voice state — it's all in-memory
  (`ConcurrentDictionary`), so a server restart drops the tracking (clients
  re-establish on reconnect).
