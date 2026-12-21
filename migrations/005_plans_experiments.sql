-- Plans you created in Stripe from the plan builder. Prices are your own; nothing here
-- names a person.
CREATE TABLE created_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES products(id) ON DELETE CASCADE,
  -- One per press of "Create in Stripe", so a double press makes one plan.
  request_id uuid NOT NULL UNIQUE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  features text[] NOT NULL CHECK (cardinality(features) BETWEEN 1 AND 20),
  monthly_price numeric(12, 2) NOT NULL CHECK (monthly_price > 0),
  currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
  stripe_product_id text NOT NULL,
  stripe_price_id text NOT NULL,
  checkout_url text CHECK (checkout_url IS NULL OR checkout_url LIKE 'https://_%'),
  livemode boolean NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A price test: a new plan shown to some groups (treatment) and not to others (control).
CREATE TABLE experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES products(id) ON DELETE CASCADE,
  proposal text NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  hypothesis text NOT NULL CHECK (length(hypothesis) <= 1000),
  tier_name text NOT NULL CHECK (length(tier_name) BETWEEN 1 AND 80),
  tier_price numeric(12, 2) NOT NULL CHECK (tier_price > 0),
  billing_period text NOT NULL CHECK (billing_period IN ('monthly', 'annual', 'one-off')),
  targets_cause text NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'concluded')),
  started_at timestamptz NOT NULL DEFAULT now(),
  concluded_at timestamptz,
  CHECK ((status = 'concluded') = (concluded_at IS NOT NULL))
);

CREATE TABLE experiment_groups (
  experiment_id uuid NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  variant text NOT NULL CHECK (variant IN ('treatment', 'control')),
  PRIMARY KEY (experiment_id, group_id)
);
CREATE INDEX experiment_groups_group_idx ON experiment_groups (group_id);
