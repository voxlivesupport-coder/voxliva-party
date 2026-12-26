# VoxLiva Admin Control Panel — implementation notes

The `/admin.html` file is a public static asset, but every data/action API used by the panel is protected by bearer authentication and the database-backed `admin` role. Do not treat the URL being hidden as security.

## Bootstrap the first administrator

1. Register the intended admin account through the normal app flow.
2. Find its 8-digit public VoxLiva ID.
3. Add that ID to `.env` as `ADMIN_PUBLIC_IDS=12345678` (multiple IDs are comma-separated).
4. Restart the server. The auth store promotes allowlisted accounts to the `admin` role when the account is loaded. Do not put ordinary user IDs in this setting.
5. Sign in at `/admin.html` with that account's username/ID and password. Device-only accounts without a password must first bind/set a password through a supported account-security flow.

## Database update

Run `npm run migrate` before using the new panel. Migration `011_admin_control.sql` adds moderation fields and persistent seller, family, SBIP, notices, and security-support tables.

## Real modules wired in this build

- Dashboard counts: PostgreSQL user, room, gift, seller, family, and SBIP records.
- User search and ID ban/unban; DP upload ban/unban; mute/suspend controls; force logout. ID ban and timed suspension revoke sessions; connected sockets are revalidated. DP ban is enforced by the profile-photo upload service.
- Room list, close/reopen, and lock/unlock. Admin close notifies connected room clients and clears room presence/state.
- Seller account creation/application, approval, suspension, and rejection. An admin can record a payment only after confirming it outside VoxLiva; the transaction atomically credits the buyer wallet, writes the wallet ledger, records the seller sale, and accrues commission. Automated payment-provider verification, seller self-service sales, commission withdrawal/payout, and reversals are not wired.
- Family creation/status management and family-member persistence tables. The member-facing family UI/invitation/join workflow is not yet wired.
- SBIP membership records and admin assignment. SBIP entitlement checks in every app feature are not yet wired.
- Gift catalog create/update, wallet adjustment using the existing server-authoritative wallet ledger, announcement record creation, and admin audit log.

## Important limitations

This is not a declaration that every sidebar item is complete. Country/IP/device rule enforcement, report submission/review workflows, automated seller payment-provider verification and payouts, family invitations/member management, SBIP entitlement enforcement/rewards, PK/game event controls, push delivery, API key/webhook management, and production analytics/time-series charts still require implementation. Announcement records are persisted; delivery to all app clients requires app-side polling/socket delivery. The admin UI deliberately shows an explicit not-connected state for modules that do not have a real API.

A production launch still requires applying migrations to the real PostgreSQL database, setting a strong `JWT_SECRET`, restricting `CORS_ORIGINS`, enabling HTTPS, reviewing backups, and running the PostgreSQL integration and real-device tests. Unit tests alone do not prove production readiness.

## Custom Video Gifts (added 2026-11-30)

Admin Panel → **Gift Management** → **🎬 Custom Video Gifts**.

- **Add:** name, description, diamond price, optional bean reward (what the receiver earns, default 0), a 7–10 s MP4/WebM video (max 30 MB) and a thumbnail (JPG/PNG/WebP; if left empty a frame of the video is used). **Publish** puts the gift into every user's Gift Box → **Customized** tab (and the "Gifts" tab) within seconds (open apps are told over the socket; the Gift Box also re-reads the catalog when it is opened).
- **Edit** name / description / price / bean reward / video / thumbnail. A new price applies to future sends only; past transactions keep what was charged.
- **Enable / Disable:** a disabled gift disappears from the Gift Box and the server refuses to send it.
- **Delete:** a gift that was never sent is removed completely (with its files). A gift that has been sent is hidden and disabled but kept in the database so gift history, rankings and the wallet ledger stay intact.
- Video length is checked in the browser, and again on the server (read from the MP4 header; WebM relies on the browser-measured length). Accepted range 7 s to 10 s (±0.25 s container rounding).
- Files are stored under `UPLOAD_DIR/gifts/` and served from `/uploads/gifts/…`. On hosts with an ephemeral disk (Railway without a volume) uploaded files vanish on redeploy: mount a volume on `UPLOAD_DIR`.

API (admin session required): `GET /api/admin/custom-gifts`, `POST /api/admin/custom-gifts/video?durationMs=` (raw `video/mp4|webm`), `POST /api/admin/custom-gifts/thumbnail` (raw image), `POST /api/admin/custom-gifts`, `PUT /api/admin/custom-gifts/:id`, `POST /api/admin/custom-gifts/:id/action {action: enable|disable}`, `DELETE /api/admin/custom-gifts/:id`.
User API: `GET /api/gifts` now also returns `custom, description, videoUrl, thumbnailUrl, durationMs` for custom gifts.
Socket: `gift:sent` of a custom gift carries `video {url, thumbnailUrl, durationMs, name, unitPrice}`; new broadcast `gifts:changed`.
Migration: `012_custom_video_gifts.sql` (additive `ALTER TABLE … ADD COLUMN IF NOT EXISTS`; existing users, rooms, gifts, wallets and ledger rows are not modified).
