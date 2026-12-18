"""Reset Supabase demo data before the presentation.

  agent\\.venv\\Scripts\\python.exe scripts\\reset_demo.py          # dry run: prints the plan, changes nothing
  agent\\.venv\\Scripts\\python.exe scripts\\reset_demo.py --yes    # do it

Deletes ONLY test data created since --since (default: today 00:00 UTC):
  - deviations created since then
  - readings since then whose source is not 'seed', plus earlier runs' baseline rows (source 'seed', since then)
  - interventions since then
Keeps: the original seed (older rows), zones, limits, calibrations, hepa_log and audit_log (hash chain).
Then inserts an OK baseline over the last ~2 hours so Daytona has something to compare with:
  10 readings for FL-02-needle and 5 for FL-02-stopper (source 'seed', operator OP-07).
"""
import argparse
import os
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

BASELINE = {"FL-02-needle": 10, "FL-02-stopper": 5}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--yes", action="store_true", help="actually delete and insert (default: dry run)")
    ap.add_argument("--since", help="ISO time; default today 00:00 UTC")
    args = ap.parse_args()

    from supabase import create_client
    c = create_client(os.environ["SUPABASE_URL"].strip(), os.environ["SUPABASE_SERVICE_ROLE_KEY"].strip())

    now = datetime.now(timezone.utc)
    since = args.since or now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

    devs = c.table("deviations").select("id,status,reading_id").gte("created_at", since).execute().data or []
    readings = c.table("readings").select("id,zone_id,source,status").gte("taken_at", since).execute().data or []
    interventions = c.table("interventions").select("id,zone_id,kind").gte("happened_at", since).execute().data or []

    # Readings referenced by deviations we keep must stay (FK).
    kept_refs = {
        d["reading_id"] for d in (c.table("deviations").select("reading_id").lt("created_at", since).execute().data or [])
    }
    reading_ids = [r["id"] for r in readings if r["id"] not in kept_refs]

    rng = random.Random(42)
    start = now - timedelta(minutes=110)
    end = now - timedelta(minutes=5)
    new_rows = []
    for zone, n in BASELINE.items():
        for i in range(n):
            t = start + (end - start) * (i / max(1, n - 1))
            new_rows.append({
                "zone_id": zone,
                "um_0_5": rng.randint(900, 1400),
                "um_5": rng.randint(1, 6),
                "status": "OK",
                "operator_id": "OP-07",
                "source": "seed",
                "taken_at": t.isoformat(),
            })

    print(f"Since {since}  ({'EXECUTE' if args.yes else 'DRY RUN - nothing changes'})")
    print(f"- delete {len(devs)} deviations: {', '.join(f'{d['id']} ({d['status']})' for d in devs) or 'none'}")
    print(f"- delete {len(reading_ids)} readings: ids {reading_ids or 'none'}")
    print(f"- delete {len(interventions)} interventions: ids {[i['id'] for i in interventions] or 'none'}")
    print(f"- insert {len(new_rows)} OK baseline readings "
          f"({', '.join(f'{z}: {n}' for z, n in BASELINE.items())}), "
          f"{start:%H:%M}-{end:%H:%M} UTC, 0.5um 900-1400, 5um 1-6")
    print("- keep audit_log, zones, limits, calibrations, hepa_log and the original seed")

    if not args.yes:
        print("\nRun again with --yes to apply.")
        return 0

    if devs:
        c.table("deviations").delete().in_("id", [d["id"] for d in devs]).execute()
    if reading_ids:
        c.table("readings").delete().in_("id", reading_ids).execute()
    if interventions:
        c.table("interventions").delete().in_("id", [i["id"] for i in interventions]).execute()
    ins = c.table("readings").insert(new_rows).execute().data or []
    print(f"\nDone: deleted {len(devs)} deviations, {len(reading_ids)} readings, "
          f"{len(interventions)} interventions; inserted {len(ins)} OK readings.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
