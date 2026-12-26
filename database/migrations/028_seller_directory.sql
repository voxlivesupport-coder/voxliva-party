-- Seller directory contact settings. WhatsApp is optional and managed only by admins.
ALTER TABLE seller_accounts ADD COLUMN IF NOT EXISTS whatsapp_number TEXT;
ALTER TABLE seller_accounts ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_seller_directory ON seller_accounts(is_official DESC, status, id DESC);
