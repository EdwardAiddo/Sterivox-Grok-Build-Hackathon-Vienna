"""Sterivox preflight: is everything up before the demo? Takes about 5 seconds and changes nothing.

  agent\\.venv\\Scripts\\python.exe scripts\\preflight.py [--public-mcp https://<tunnel>/mcp]

Prints only whether each env variable is set, never its value. Does not fire the Grok Bot webhook
(use scripts/e2e_backend.py for the full chain).
"""
import argparse
import json
import os
import socket
import sys
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "agent" / ".env.local", override=True)

REQUIRED = [
    "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "MAZED_API_KEY",
    "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GROKBOT_WEBHOOK_URL", "GROKBOT_WEBHOOK_KEY",
]
fails = 0


def report(name: str, ok: bool, detail: str = "") -> None:
    global fails
    fails += 0 if ok else 1
    print(f"[{'OK  ' if ok else 'FAIL'}] {name}" + (f"  ({detail})" if detail else ""), flush=True)


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def mcp_tools(url: str) -> list[str]:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
        "User-Agent": "sterivox-preflight", "ngrok-skip-browser-warning": "1",
    })
    with urllib.request.urlopen(req, timeout=15) as r:
        text = r.read().decode()
    if not text.lstrip().startswith("{"):
        text = next(l[5:] for l in text.splitlines() if l.startswith("data:"))
    return [t["name"] for t in json.loads(text)["result"]["tools"]]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--public-mcp", help="public tunnel URL ending in /mcp (what Grok Bot uses)")
    args = ap.parse_args()

    missing = [n for n in REQUIRED if not (os.getenv(n) or "").strip()]
    report("env variables set", not missing, "missing: " + ", ".join(missing) if missing else f"{len(REQUIRED)} present")

    try:
        from supabase import create_client
        c = create_client(os.environ["SUPABASE_URL"].strip(), os.environ["SUPABASE_SERVICE_ROLE_KEY"].strip())
        zones = c.table("zones").select("id").execute().data or []
        devs = c.table("deviations").select("id,status").order("id").execute().data or []
        drafts = sum(1 for d in devs if d.get("status") == "draft_ready")
        report("Supabase reachable", bool(zones), f"{len(zones)} zones, {len(devs)} deviations, {drafts} draft_ready")
    except Exception as exc:
        report("Supabase reachable", False, type(exc).__name__)

    try:
        names = mcp_tools("http://localhost:8787/mcp")
        report("MCP server :8787", "get_deviation" in names, f"{len(names)} tools")
    except Exception as exc:
        report("MCP server :8787", False, f"{type(exc).__name__} - run: cd mcp-server; npm run dev")

    if args.public_mcp:
        try:
            names = mcp_tools(args.public_mcp)
            report("MCP via public tunnel", "get_deviation" in names, f"{len(names)} tools")
        except Exception as exc:
            report("MCP via public tunnel", False, f"{type(exc).__name__}: {exc}"[:160])
    else:
        print("[skip] MCP via public tunnel  (pass --public-mcp https://<tunnel>/mcp)")

    report("Dashboard :5173", port_open(5173), "" if port_open(5173) else "run: cd dashboard; npm run dev")
    print(f"[info] Operator UI :5174 {'up' if port_open(5174) else 'not running (optional)'}")

    lk = (os.getenv("LIVEKIT_URL") or "").strip().replace("wss://", "https://").replace("ws://", "http://")
    if lk:
        try:
            urllib.request.urlopen(urllib.request.Request(lk, headers={"User-Agent": "sterivox-preflight"}), timeout=10)
            report("LiveKit Cloud reachable", True)
        except urllib.error.HTTPError:
            report("LiveKit Cloud reachable", True, "host answers")
        except Exception as exc:
            report("LiveKit Cloud reachable", False, type(exc).__name__)

    print("[info] voice agent: check that `python agent.py dev` shows 'registered worker' in its terminal")
    print("\nALL GOOD" if fails == 0 else f"\n{fails} problem(s) above")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
