-- A group is the accounts Rebound believes belong to one person or team.
CREATE TABLE groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'contacted', 'legitimate', 'converted')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  -- Feature name -> times used, at most 50 names per group.
  feature_usage jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(feature_usage) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per account in your product. Emails and browser ids are stored only as salted
-- fingerprints, plus a masked email ("m•••@gmail.com") for people to read.
CREATE TABLE signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text NOT NULL UNIQUE CHECK (length(account_id) BETWEEN 1 AND 200),
  device_hash text NOT NULL,
  email_hash text,
  email_masked text NOT NULL DEFAULT 'hidden',
  group_id uuid REFERENCES groups(id) ON DELETE SET NULL,
  paid_at timestamptz,
  paid_monthly numeric(12, 2) CHECK (paid_monthly IS NULL OR paid_monthly >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX signups_device_idx ON signups (device_hash);
CREATE INDEX signups_email_idx ON signups (email_hash) WHERE email_hash IS NOT NULL;
CREATE INDEX signups_group_idx ON signups (group_id);
CREATE INDEX groups_updated_idx ON groups (updated_at DESC);
