#!/usr/bin/env bash
# Probe the public FuelCenter link: 20 requests per round, every 20 s, up to ~10 min; stops after 2 clean rounds in a row.
U=https://fuel.nastrology.my.id/health; clean=0
for round in $(seq 1 30); do
  ok=0; bad=0; sample=""
  for i in $(seq 1 20); do
    out=$(curl -s -m 20 -D /tmp/probe_h.$$ -o /tmp/probe_b.$$ -w '%{http_code}' $U)
    if [ "$out" = 200 ]; then ok=$((ok+1)); else bad=$((bad+1)); [ -z "$sample" ] && sample="code=$out body=[$(head -c 80 /tmp/probe_b.$$ | tr -d '\n')] $(grep -iE '^(server|cf-cache-status|content-length):' /tmp/probe_h.$$ | tr -d '\r\n' | tr '\n' ' ')"; fi
  done
  echo "$(date +%H:%M:%S) round $round: ok=$ok non200=$bad ${sample}"
  if [ "$bad" = 0 ]; then clean=$((clean+1)); else clean=0; fi
  [ "$clean" -ge 2 ] && { echo "STABLE"; break; }
  sleep 20
done
rm -f /tmp/probe_h.$$ /tmp/probe_b.$$
