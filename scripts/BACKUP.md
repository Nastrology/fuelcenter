# Backup database FuelCenter

Pasang sekali di server:

```bash
cd ~/fuelcenter && git pull
chmod +x scripts/backup-db.sh
./scripts/backup-db.sh
```

Jadwalkan tiap malam jam 01.00 lewat crontab (`crontab -e`), tambah baris:

```cron
0 1 * * * cd ~/fuelcenter && ./scripts/backup-db.sh >> ~/fuelcenter-backup/backup.log 2>&1
```

Hasil: `~/fuelcenter-backup/backup-YYYY-MM-DD.sql.gz`, tersimpan 30 hari terakhir.
Restore bila perlu: `gunzip -c backup-YYYY-MM-DD.sql.gz | docker compose exec -T db psql -U fuelcenter -d fuelcenter`
