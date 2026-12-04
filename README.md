# FuelCenter

Aplikasi utama FuelCenter — https://fuel.nastrology.my.id/

Branch `main` ini berisi aplikasi utama (API + halaman admin).
Aplikasi lapangan fuel-web ada di branch `fuel-web`.

## Isi

| Path | Keterangan |
|---|---|
| `api/` | API Node.js (src, public, test) |
| `db/` | Migrasi schema PostgreSQL |
| `tools/` | Script bantu (backup, patch fuel-web, import) |
| `docker-compose.yml` | db + api (nilai rahasia dari `.env`) |
| `README-OPS.md` | Panduan operasional |

## Jalankan

1. Salin `.env.example` menjadi `.env`, isi nilainya.
2. `docker compose up -d`
3. API: http://127.0.0.1:3100/health

## Yang tidak ada di repo

Rahasia (`.env`, `keys/`), backup database (`backups/`), file Excel
sumber (`source/`), hasil build (`dist/`, `fuel-web-patched*/`),
dan data runtime (`data/`, `node_modules/`, `venv/`).
