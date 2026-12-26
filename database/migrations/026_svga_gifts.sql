-- SVGA gifts: gifts_catalog.media_kind learns 'svga' (full-screen animated SVGA played in the room). Purely additive.
-- For an svga gift: svg_url = the .svga file, thumbnail_url = the small preview picture shown in the Gift Box.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT con.conname FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid
           WHERE rel.relname = 'gifts_catalog' AND con.contype = 'c' AND pg_get_constraintdef(con.oid) ILIKE '%media_kind%'
  LOOP
    EXECUTE format('ALTER TABLE gifts_catalog DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE gifts_catalog ADD CONSTRAINT gifts_catalog_media_kind_check CHECK (media_kind IN ('video','svg','svga'));

-- Two gifts supplied by the owner (Customized tab of the Gift Box). Receiver beans = price (same 1:1 rule as the built-in gifts).
INSERT INTO gifts_catalog(id, name, category, diamond_cost, bean_reward, active, is_custom, description, video_url, thumbnail_url, duration_ms, media_kind, svg_url, original_filename)
VALUES
 ('sg_eagle', 'Eagle', 'customized', 1000000, 1000000, true, true, '', NULL, '/assets/gifts/eagle.png', 5000, 'svga', '/assets/gifts/eagle.svga', 'audio_synced_sample.svga'),
 ('sg_star',  'Star',  'customized',  200000,  200000, true, true, '', NULL, '/assets/gifts/star.png',  5000, 'svga', '/assets/gifts/star.svga',  'star.svga')
ON CONFLICT (id) DO NOTHING;
