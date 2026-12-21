-- Teammates who sign in to the admin screen. The owner signs in as "admin" with
-- REBOUND_ADMIN_PASSWORD and is not stored here. Passwords are kept only as scrypt hashes.
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9._-]{1,39}$' AND name <> 'admin'),
  password_hash text NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Further products, each with its own keys. The keys in the environment stay the main
-- product's, which is product_id NULL below. Only a SHA-256 fingerprint of the server key is kept.
CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  public_key text NOT NULL UNIQUE CHECK (public_key LIKE 'rb_pub_%'),
  server_key_hash text NOT NULL UNIQUE CHECK (server_key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- At most 20 further products.
CREATE FUNCTION products_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM products) >= 20 THEN
    RAISE EXCEPTION 'Rebound holds up to 20 further products.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_limit BEFORE INSERT ON products FOR EACH ROW EXECUTE FUNCTION products_limit();

ALTER TABLE groups ADD COLUMN product_id uuid REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE signups ADD COLUMN product_id uuid REFERENCES products(id) ON DELETE CASCADE;

-- An account id is unique within its product, not across products.
ALTER TABLE signups DROP CONSTRAINT signups_account_id_key;
CREATE UNIQUE INDEX signups_product_account_idx
  ON signups (coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid), account_id);
CREATE INDEX groups_product_idx ON groups (product_id);
