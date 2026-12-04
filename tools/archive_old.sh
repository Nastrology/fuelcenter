#!/usr/bin/env bash
# Archive + verify each old project folder. Does NOT delete anything.
cd /home/ubuntu || exit 1
OUT=/home/ubuntu/_arsip-lama; : > "$OUT/STATUS"
for n in hermes-agent-new osint-venv autoresearch-dlmm hermes-bot unicrit alpha-whale-scanner-lite meridian-growth-assistant fees-maxi charon-smart solana_env meridian-fee-farming solscan-bot freelance; do
  if tar -czf "$OUT/$n.tar.gz" "$n" 2>>"$OUT/errors.log" && gzip -t "$OUT/$n.tar.gz" && tar -tzf "$OUT/$n.tar.gz" >/dev/null; then
    echo "OK   $n $(du -h "$OUT/$n.tar.gz" | cut -f1)" >> "$OUT/STATUS"
  else
    echo "FAIL $n" >> "$OUT/STATUS"
  fi
done
echo DONE >> "$OUT/STATUS"
