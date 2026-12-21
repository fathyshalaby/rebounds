-- One row of install-wide settings: your prices and how you describe your product. Used in
-- explanations and suggested offers.
CREATE TABLE settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  price_monthly numeric(12, 2) NOT NULL DEFAULT 24 CHECK (price_monthly >= 0),
  price_annual numeric(12, 2) NOT NULL DEFAULT 230 CHECK (price_annual >= 0),
  cost_per_free_user numeric(12, 2) NOT NULL DEFAULT 0.9 CHECK (cost_per_free_user >= 0),
  currency text NOT NULL DEFAULT 'EUR' CHECK (currency ~ '^[A-Z]{3}$'),
  company text NOT NULL DEFAULT '' CHECK (length(company) <= 120),
  product_name text NOT NULL DEFAULT '' CHECK (length(product_name) <= 120),
  product_summary text NOT NULL DEFAULT '' CHECK (length(product_summary) <= 300),
  sender_name text NOT NULL DEFAULT '' CHECK (length(sender_name) <= 120),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO settings DEFAULT VALUES;

-- The latest AI explanation of a group.
CREATE TABLE diagnoses (
  group_id uuid PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  diagnosis text NOT NULL,
  category text NOT NULL,
  offer_type text NOT NULL,
  offer_draft text NOT NULL,
  confidence_note text NOT NULL,
  prompt_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The offer shown inside your product to a group's browsers. Copy only.
CREATE TABLE offers (
  group_id uuid PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  headline text NOT NULL CHECK (length(headline) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 600),
  price numeric(12, 2) NOT NULL CHECK (price >= 0),
  period text NOT NULL CHECK (period IN ('monthly', 'annual', 'one-off')),
  cta text NOT NULL CHECK (length(cta) BETWEEN 1 AND 40),
  checkout_url text NOT NULL DEFAULT '' CHECK (length(checkout_url) <= 2000),
  live boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- An offer is shown only with a secure checkout link.
  CONSTRAINT offers_live_needs_https CHECK (NOT live OR checkout_url LIKE 'https://_%')
);

-- No live offer for a group marked real shared use or converted, or one the explanation
-- says to leave alone. Enforced here as well as in the code.
CREATE FUNCTION offers_allowed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.live AND EXISTS (
    SELECT 1 FROM groups g WHERE g.id = NEW.group_id AND g.status IN ('legitimate', 'converted')
  ) THEN
    RAISE EXCEPTION 'No offer is shown to a group marked real shared use or converted.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.live AND EXISTS (
    SELECT 1 FROM diagnoses d WHERE d.group_id = NEW.group_id AND d.offer_type IN ('throttle', 'do nothing')
  ) THEN
    RAISE EXCEPTION 'The explanation recommends no offer for this group.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER offers_allowed BEFORE INSERT OR UPDATE ON offers FOR EACH ROW EXECUTE FUNCTION offers_allowed();

-- Marking a group real shared use or converted switches its offer off.
CREATE FUNCTION groups_stop_offers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('legitimate', 'converted') THEN
    UPDATE offers SET live = false, updated_at = now() WHERE group_id = NEW.id AND live;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER groups_stop_offers AFTER UPDATE OF status ON groups FOR EACH ROW EXECUTE FUNCTION groups_stop_offers();

-- A new explanation that recommends no offer switches the offer off too.
CREATE FUNCTION diagnoses_stop_offers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.offer_type IN ('throttle', 'do nothing') THEN
    UPDATE offers SET live = false, updated_at = now() WHERE group_id = NEW.group_id AND live;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER diagnoses_stop_offers AFTER INSERT OR UPDATE ON diagnoses FOR EACH ROW EXECUTE FUNCTION diagnoses_stop_offers();

-- Views and accepts, once per browser per day.
CREATE TABLE offer_events (
  id bigserial PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view', 'accept')),
  device_hash text NOT NULL,
  day date NOT NULL DEFAULT current_date,
  UNIQUE (group_id, kind, device_hash, day)
);
