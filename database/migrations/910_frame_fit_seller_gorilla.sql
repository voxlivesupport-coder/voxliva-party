-- Seller Treasure and Super Admin Gorilla were seeded (017) with a placeholder geometry (size 2.22, centre 0.5/0.5) copied from Golden Fire Swirl.
-- Their photo openings are smaller and sit higher than that, so the profile photo was drawn too small and too low and an empty gap showed inside the frame.
-- These values were MEASURED from the .svga art (server/assets/svgaFrameFit.js: opening of the frame, median over 9 animation frames).
-- Only rows still at the untouched placeholder are changed, so a geometry an admin already tuned by hand is never overwritten.
UPDATE frames_catalog SET fit_size = 1.685, fit_cx = 0.500, fit_cy = 0.457, updated_at = now()
 WHERE id = 'seller_treasure' AND fit_size = 2.220 AND fit_cx = 0.500 AND fit_cy = 0.500;
UPDATE frames_catalog SET fit_size = 1.807, fit_cx = 0.500, fit_cy = 0.452, updated_at = now()
 WHERE id = 'super_admin_gorilla' AND fit_size = 2.220 AND fit_cx = 0.500 AND fit_cy = 0.500;
