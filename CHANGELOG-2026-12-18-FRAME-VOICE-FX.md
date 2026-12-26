# 2026-12-18 — Seat frame sizing and equipped-frame audio effect

- Increased the numbered-seat profile photo from 115px to 120px and recalculated the SVGA frame box/offset from the measured opening geometry (2.22x, centred at 0.5/0.479). The photo remains clipped in its own circular wrapper; the animated frame remains a non-clipping sibling overlay.
- Preserved the 140px owner/top-seat layout and the shared dynamic frame renderer. The numbered-seat change is a small proportional enlargement intended to stay within existing seat spacing.
- Added a subtle 190ms echo/space effect to the outgoing mixed audio bus when the signed-in user has a currently equipped frame in the server-fed active-frame map.
- Both microphone speech and the supported room music-player stream pass through the same effect graph for LiveKit and built-in WebRTC mesh. Other room members receive the processed outgoing track; local-only playback is not used as a substitute.
- Effect state follows server active-frame updates and is rebuilt when frame ownership changes. Audio graph nodes are disconnected/closed on cleanup or when processing is no longer required.
- Added regression tests for active-frame lookup, both audio transports, mic/music processing and live state changes.
- Real multi-device audio quality, Android browser latency and frame/seat visual overlap still require live-device verification; automated source tests do not prove actual carrier/network audio behaviour.
