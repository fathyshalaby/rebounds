-- Accounts from your own system: your server (or an upload on the admin screen) can send an
-- account id and email without a browser. device_hash stays empty until the account's first
-- visit, and an empty one never matches anything. imported_at marks people who already used
-- your product when you brought them in.
ALTER TABLE signups ALTER COLUMN device_hash DROP NOT NULL;
ALTER TABLE signups ADD COLUMN imported_at timestamptz;
