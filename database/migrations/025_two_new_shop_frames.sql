-- Two more animated (SVGA) frames supplied by the owner, live in the shop at 200,000 Diamonds each (permanent: duration_days NULL).
-- Admin Panel > Frame Management can still change the price / duration / active flag later. Safe to run twice (ON CONFLICT DO NOTHING).
-- Geometry: both art files are square; the avatar should sit inside the ring's hole.
--   golden_ring  (400x400 canvas): ring hole is ~77% of the canvas  -> size 1.32, centred
--   emerald_ring (220x220 canvas): ring hole is ~68% of the canvas  -> size 1.45, centre y 0.509
INSERT INTO frames_catalog(id, name, kind, asset_path, original_filename, diamond_price, duration_days, is_active, fit_size, fit_cx, fit_cy, native_px)
VALUES
 ('golden_ring',  'Golden Ring',  'svga', '/assets/golden_ring_frame.svga',  's04.svga',           200000, NULL, true, 1.320, 0.500, 0.500, 400),
 ('emerald_ring', 'Emerald Ring', 'svga', '/assets/emerald_ring_frame.svga', 'vector_sample.svga', 200000, NULL, true, 1.450, 0.500, 0.509, 220)
ON CONFLICT (id) DO NOTHING;
