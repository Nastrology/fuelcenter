-- Security audit fixes. Apply BEFORE restarting the API with the matching code (auth reads users.token_version / ss6_blocked,
-- Transfer-mode LOKASI saves write ft_locations.created_by). Idempotent; one transaction.
BEGIN;

-- token revocation: the JWT carries tv = token_version; bumped on password change, admin reset and deactivation
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version int NOT NULL DEFAULT 0;
-- owner decision: after an admin password reset the SS6 password fallback stays off until the user has set a local password
ALTER TABLE users ADD COLUMN IF NOT EXISTS ss6_blocked boolean NOT NULL DEFAULT false;

-- Transfer mode: FT locations get the same "only the person who entered it" rule as transfers / FT reports (old rows: NULL = no owner)
ALTER TABLE ft_locations ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);

-- C1: two jalur from the same tandon may both start at the same flow on the same day; the natural key now includes jalur.
-- NULLS NOT DISTINCT keeps rows without a jalur unique on (tanggal, dari, flow_awal) as before.
-- Checked before writing: no duplicates under the new key (SELECT tanggal,dari,jalur,flow_awal,count(*) ... HAVING count(*)>1 -> 0 rows).
-- sync.js matches the index NAME (transfers_kunci) for its duplicate message; column order is (tanggal, dari, jalur, flow_awal).
DROP INDEX IF EXISTS transfers_kunci;
CREATE UNIQUE INDEX transfers_kunci ON transfers (tanggal, dari, jalur, flow_awal) NULLS NOT DISTINCT
  WHERE deleted_at IS NULL AND flow_awal IS NOT NULL;

COMMIT;
