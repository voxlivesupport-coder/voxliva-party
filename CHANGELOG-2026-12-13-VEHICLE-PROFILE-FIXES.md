# VoxLiva fixes — 2026-12-13

## Vehicle room-entry playback
- Room entry SVGA playback is now capped at 5 seconds, with the SVGA player's embedded audio track retained during playback.
- Added a synchronous Web Audio resume/unlock hook on the room-entry tap to improve mobile browser audio autoplay compatibility.
- The room join response/event path and bundled vehicle assets remain server-authoritative; the selected equipped vehicle is still read from the server.

## Gender and country profile display
- Profile updates now accept and validate `male` / `female` and persist the value in the existing `users.gender` column.
- Profile Modify now has explicit Male and Female controls and saves the selected value.
- The signed-in profile gender symbol follows the saved value.
- Country flag is generated from the saved ISO country code and displayed below the level.
- Public user profiles now expose gender and show level, gender, and country flag metadata.

## Asset audit
- The ZIP contains six bundled vehicle SVGA assets.
- Five bundled SVGA assets contain audio; `space_fighter.svga` has no embedded audio.
- The bundled assets range from 3.00 to 6.53 seconds; playback is capped at five seconds.

## Verification
- `npm run check`: passed.
- `npm test`: 386/386 passed.
- `npm run verify:ui`: passed.
- Browser E2E suite could not run in this environment because Playwright is not installed at `/opt/npm-tools/node_modules/playwright`.
