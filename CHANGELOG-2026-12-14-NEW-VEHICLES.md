# 2026-12-14 - Three new entry vehicles (with sound)
Converted from the supplied MP4s (3080, 3081, 3083) into normal transparent SVGA files, each with its own sound.

| Vehicle | File | Length | Size |
|---|---|---|---|
| Lime City Supercar (3080) | public/assets/vehicles/lime_city_supercar.svga | 5 s (original 6 s, last second trimmed + 0.5 s fade) | 5.8 MB |
| White Stallion (3081) | public/assets/vehicles/white_stallion.svga | 3 s | 1.1 MB |
| Neon City Racer (3083) | public/assets/vehicles/neon_city_racer.svga | 4 s | 4.8 MB |

## Run once
`npm run migrate` (adds 022_more_vehicles.sql, seeds the 3 vehicles: active, 500,000 Diamonds, 30 days), then restart.
They then appear in the Vehicle Store; an owner who equips one gets the full-screen effect + sound when entering a room.
Admin can also send one to a user ID (Admin > Vehicle Management).

## Notes
- The MP4s had NO audio track. The sounds are SYNTHESISED (engine / hooves + neigh / electric racer), not recordings: scripts/make-vehicle-sounds.py.
  To use real recordings: `python3 scripts/video-to-svga.py IN.mp4 OUT.svga --audio your.mp3`.
- The player stops every entry effect after 5 s, so longer videos are trimmed to 5 s.
- New tools: scripts/video-to-svga.py (alpha-packed MP4 -> SVGA), scripts/make-vehicle-sounds.py.
- New test: tests/vehicle-assets.test.js. NOT tested here: real phone playback / actual loudness (no browser, PostgreSQL or speakers in the build environment).
