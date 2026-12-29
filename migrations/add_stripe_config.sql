-- Dynamic Stripe Hosted Checkout & payment add-on configuration (currency,
-- promo codes, automatic tax, PDF invoices, phone/billing/terms collection, and
-- optional payment_method_configuration ID).
-- Applied automatically on boot by testConnection() in config/db.js; kept here for the record.
ALTER TABLE configurations
  ADD COLUMN IF NOT EXISTS stripe_config JSONB;

