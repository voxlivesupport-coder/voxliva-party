-- Three more built-in vehicles (entry effects) converted from the owner's MP4 files, each with its own sound (bundled under /assets/vehicles/).
-- Same rules as the first six: ACTIVE, 500,000 Diamonds, valid 30 days after purchase. Rename / re-price / deactivate in Admin > Vehicles.
INSERT INTO vehicles_catalog(id, name, asset_path, original_filename, diamond_price, duration_days, is_active, width, height, fps, frames, has_audio, bytes) VALUES
 ('veh_lime_city_supercar', 'Lime City Supercar', '/assets/vehicles/lime_city_supercar.svga', '3080.mp4', 500000, 30, true, 564, 1224, 20, 100, true, 6060103),
 ('veh_white_stallion',     'White Stallion',     '/assets/vehicles/white_stallion.svga',     '3081.mp4', 500000, 30, true, 564, 1224, 20,  60, true, 1181180),
 ('veh_neon_city_racer',    'Neon City Racer',    '/assets/vehicles/neon_city_racer.svga',    '3083.mp4', 500000, 30, true, 564, 1224, 20,  80, true, 5050348)
ON CONFLICT (id) DO NOTHING;
