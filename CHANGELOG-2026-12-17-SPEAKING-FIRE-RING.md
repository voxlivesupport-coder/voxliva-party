# 2026-12-17 — Live speaking "Royal Inferno" fire ring

## What users see
- Whoever is TALKING on a mic seat (numbered seats AND the top/owner seat) gets the animated fire ring around the profile picture.
- Whoever is PLAYING MUSIC from the room music player while holding a seat gets the same ring (even if the mic is off).
- EVERY user in the room sees it, on every speaker (before: only your own seat glowed, with a green halo).
- The ring disappears about 0.5-2.5 s after the voice / music stops, or immediately if the seat is muted / left.
- The fire ring replaces the old green halo; the animation is your supplied canvas design (5 glow layers, flame tongues, sparks, embers), drawn behind the avatar and frame.
- Reduced-motion phones keep the old static halo.

## How it works
- Sender (frontend/room-bridge.inc.js): my mic voice detector (vad) or my music player -> `VoxRoom.speaking(true)` on start, heartbeat every 1.2 s, `false` on stop.
- Server (server/sockets/hub.js, event `voice:speaking`): relays `{userId, speaking}` to the room ONLY if that user holds an un-muted seat; the id comes from the socket, never from the message; rate limited; permission list cached 1.5 s and reset on any seat/mute change.
- Receiver: every client keeps "speaking until" times per user and lights the matching seat; entries expire by themselves, so a lost "stopped" message cannot leave a stuck ring.
- Drawing: ONE shared 30 fps loop, only for seats that are speaking (lighter than the sample: 180-point rings, batched flame strokes, no per-spark shadows).

## Files
- server/sockets/hub.js (voice:speaking + cache reset), public/js/vox-room.js (`VoxRoom.speaking`)
- frontend/room-bridge.inc.js (detect, send, receive, fire drawing), frontend/speakFirePatches.js (4 patches), scripts/build-frontend.js (registered)
- public/index.html rebuilt with `npm run build:frontend`
- tests: tests/meshVoice.test.js (relay rules), tests/clientBridge.test.js (who lights up)

## Verified
- Full suite: 450/450 pass (448 before + 2 new). Fire drawing rendered in a headless browser (screenshot checked: ring only on speaking seats).
## NOT verified (test in Termux with 2+ phones)
- Real microphone detection and real music mixing across devices, and the frame rate with many simultaneous speakers on your phone.
- Music in a YouTube video room is not covered (only the room music player).
