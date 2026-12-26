-- Owner request: hide every bundled vehicle; only vehicles uploaded from the admin panel remain.
-- Reversible: purchase and ownership rows are kept. To restore: SET deleted_at=NULL, is_active=true.
UPDATE users SET equipped_vehicle=NULL WHERE equipped_vehicle IN (SELECT id FROM vehicles_catalog WHERE svga_asset_id IS NULL);
UPDATE vehicles_catalog SET is_active=false, deleted_at=now(), updated_at=now() WHERE svga_asset_id IS NULL AND deleted_at IS NULL;
