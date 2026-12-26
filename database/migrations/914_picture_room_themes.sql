-- Old colour themes are removed: rooms using one move to the VoxLiva picture. Uploaded pictures (/uploads/...) are kept.
ALTER TABLE rooms ALTER COLUMN theme SET DEFAULT 'voxliva';
UPDATE rooms SET theme = 'voxliva' WHERE theme NOT LIKE '/uploads/%';
