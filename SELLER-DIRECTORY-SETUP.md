# Seller Directory Setup

1. Deploy this build and run the normal migration command (`npm run migrate`). Migration `028_seller_directory.sql` adds the WhatsApp and Official Seller fields.
2. Sign in to `/admin`, open **Seller Management → Seller Center**, and create each seller using the real VoxLiva 8-digit User ID. Add their WhatsApp number in international format (for example, `+91...`).
3. Use **Official করুন** to place selected sellers in the Official section at the top. Use **WhatsApp** to change or clear a contact number.
4. In the app, open Wallet → **Official Seller & Seller List**. Chat opens the real VoxLiva DM thread; WhatsApp opens the seller's `wa.me` conversation.

## Online payment gateway

The existing Seller Center supports real seller-funded Diamond transfers with transactional ledger/idempotency protections. Public customer checkout is deliberately not marked live yet. Select a gateway (Razorpay, Cashfree, or PhonePe PG) and configure its merchant credentials and webhook secret before enabling online payment. Never put secret keys in the frontend or credit Diamonds from a client callback alone.
