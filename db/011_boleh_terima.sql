-- 011 Receiving from the field app (/terima). Idempotent.
-- users.boleh_terima: the admin ticks which non-admin accounts (FUELMAN) may enter new receivings (PENERIMAAN) in Receiving mode.
-- ADMIN/SCM/GL do not need it (they always may). Changed only through PENGGUNA (POST /api/setting/users/terima, audited).
ALTER TABLE users ADD COLUMN IF NOT EXISTS boleh_terima boolean NOT NULL DEFAULT false;
