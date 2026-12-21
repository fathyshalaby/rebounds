-- More clues and the tools to correct and remove data.
-- network_hash and setup_hash are fingerprints (HMAC with REBOUND_SECRET) of the network
-- neighbourhood and the browser setup; both are wiped after 30 days.
ALTER TABLE signups
  ADD COLUMN network_hash text,
  ADD COLUMN setup_hash text,
  ADD COLUMN email_throwaway boolean NOT NULL DEFAULT false,
  -- Earlier sign-up this one was linked to by network and setup when it arrived.
  ADD COLUMN matched_signup uuid REFERENCES signups(id) ON DELETE SET NULL,
  -- in_use_together: both accounts kept being used, so browser and network no longer link it
  -- (a shared mailbox still does). owner: marked by a person, never grouped again.
  ADD COLUMN kept_apart text CHECK (kept_apart IN ('in_use_together', 'owner')),
  ADD COLUMN kept_apart_at timestamptz;

CREATE INDEX signups_network_idx ON signups (network_hash, created_at) WHERE network_hash IS NOT NULL;
CREATE INDEX signups_matched_idx ON signups (matched_signup) WHERE matched_signup IS NOT NULL;
CREATE INDEX signups_last_seen_idx ON signups (last_seen_at);
