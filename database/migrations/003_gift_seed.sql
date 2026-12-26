-- Gift catalog taken from the VoxLiva HTML (GIFTS array). Prices in diamonds.
-- ASSUMPTION TO CONFIRM: receiver earns beans equal to diamond price (1:1). Change bean_reward if your economy differs.
INSERT INTO gifts_catalog(id, name, category, diamond_cost, bean_reward) VALUES
  ('lips',   'Glossy Pink Lips', 'gifts', 100000, 100000),
  ('angel',  'Angel',            'gifts', 100000, 100000),
  ('dragon', 'Fiery Red Dragon', 'gifts', 500000, 500000)
ON CONFLICT (id) DO NOTHING;
