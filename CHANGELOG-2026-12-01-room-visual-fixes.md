# VoxLiva room visual fixes — 2026-12-01

- When a custom image wallpaper is active, hide the built-in room decoration SVG. This removes the default large heart, feather wings, gold scrollwork, decorative hearts, castle and overlay from the wallpaper view so the selected image is unobstructed.
- Corrected the owner-seat label render path: the room owner's display name is blank while the top/owner seat is empty, and appears only while the real owner seat is occupied.
- Kept the server-authoritative seat state unchanged; the display now follows `S.ownerOn` rather than always printing the room owner's name.

Validation: frontend build, JavaScript syntax check, UI markup integrity check, and automated unit tests.
