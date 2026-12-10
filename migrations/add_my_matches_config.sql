-- Dynamic scoring, minimum percentage threshold, result limit, and category priority
-- configuration for My Matches (/api/my_matches/:userId).
-- Applied automatically on boot by testConnection() in config/db.js; kept here for the record.
ALTER TABLE configurations
  ADD COLUMN IF NOT EXISTS my_matches_config JSONB;

