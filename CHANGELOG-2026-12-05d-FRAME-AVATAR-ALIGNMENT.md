# 2026-12-05d — Golden Fire Swirl avatar alignment

## Issue
The detail/buy sheet mounted the frame animation into a square matching the avatar dimensions. This bypassed the asset's authored frame geometry and made the visible artwork appear undersized/misaligned relative to the profile photo.

## Fix
- Restored the asset-geometry transform for the detail preview (`w`, `h`, `x`, `y` derived from `f.w`, `f.h`, `f.cx`, `f.cy`, and `f.r`).
- Kept the shared transparent SVGA mount as the renderer, with an overflow-visible wrapper centered on the avatar.
- The avatar photo remains beneath the transparent frame; the frame now scales beyond the avatar circle to cover its perimeter.
- Existing parent API bridge, purchase, inventory, equip, and expiry behavior is unchanged.

## Validation
- Frontend build successful.
- JavaScript syntax check successful.
- Focused frame tests: 8 passed, 0 failed.
- Real Android visual alignment and live purchase still require verification on the user's device.
