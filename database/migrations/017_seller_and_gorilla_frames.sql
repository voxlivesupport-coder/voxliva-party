-- Two animated (SVGA) frames supplied by the owner. Seeded INACTIVE with a placeholder price of 1 Diamond so nobody can buy them
-- before the admin sets the real price (Admin Panel > Frame Management > Edit) and presses Activate.
-- They can already be sent to a user by the admin (Send frame to a user) while inactive. Geometry is a starting value: both art files are square
-- (300x300 and 600x600 px) and use the same placement as the existing Golden Fire Swirl frame (size 2.22 x avatar, centred).
INSERT INTO frames_catalog(id, name, kind, asset_path, original_filename, diamond_price, duration_days, is_active, fit_size, fit_cx, fit_cy, native_px)
VALUES
 ('seller_treasure',     'Seller Treasure',     'svga', '/assets/seller_treasure_frame.svga',     'seller_treasure_frame.svga',     1, NULL, false, 2.220, 0.500, 0.500, 300),
 ('super_admin_gorilla', 'Super Admin Gorilla', 'svga', '/assets/super_admin_gorilla_frame.svga', 'super_admin_gorilla_frame.svga', 1, NULL, false, 2.220, 0.500, 0.500, 600)
ON CONFLICT (id) DO NOTHING;
