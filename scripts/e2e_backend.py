"""End-to-end backend test for Sterivox, no voice needed.

Runs the demo path the voice agent takes:
  0. lookup_sop ("what do I do after an action-limit excursion") -> expect SOP-EM-022
  1. log_reading (FL-02-needle, 4180 / 12, camera)  -> expect ACTION + deviation_id
  2. add_operator_statement                          -> expect qa_notified True (Grok Bot webhook 2xx)
  3. poll Supabase every 10 s (max 4 min)            -> expect status 'draft_ready' (Grok Bot saved a report)
  4. local MCP server: tools/list + get_deviation

Run from the repo root with the agent venv:
  agent\\.venv\\Scripts\\python.exe scripts\\e2e_backend.py
Options: --skip-poll, --deviation DEV-26-xxxx (skip steps 1-2), --mcp http://localhost:8787/mcp
"""
import argparse
import asyncio
import json
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "agent"))

import agent as sv  # noqa: E402  (loads the repo-root env via dotenv)

RESULTS: list[tuple[str, bool, str]] = []


def step(name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" - {detail}" if detail else ""), flush=True)


async def call_tool(tool, **kwargs):
    """livekit FunctionTool objects are callable as the wrapped async function."""
    fn = getattr(tool, "__wrapped__", None) or getattr(tool, "_func", None) or tool
    return await fn(**kwargs)


async def check_lookup_sop() -> None:
    question = "what do I do after an action-limit excursion"
    try:
        res = await call_tool(sv.lookup_sop, question=question)
    except Exception as exc:
        step("0 lookup_sop", False, f"{type(exc).__name__}: {exc}")
        return
    sections = res.get("sections") or []
    found = any(s.get("sop_id") == "SOP-EM-022" for s in sections)
    step("0 lookup_sop", found, json.dumps(res)[:400])


async def run_agent_steps() -> str | None:
    sv.load_zones_and_limits()
    try:
        res = await call_tool(sv.log_reading, zone="FL-02-needle", um_0_5=4180, um_5=12, source="camera")
    except Exception as exc:
        step("1 log_reading", False, f"{type(exc).__name__}: {exc}")
        return None
    dev_id = res.get("deviation_id")
    step("1 log_reading", res.get("status") == "ACTION" and bool(dev_id), json.dumps(res))
    if not dev_id:
        return None
    try:
        res2 = await call_tool(
            sv.add_operator_statement,
            deviation_id=dev_id,
            statement="Stopper jam on FL-02 about five minutes ago, glove port 3.",
        )
    except Exception as exc:
        step("2 add_operator_statement", False, f"{type(exc).__name__}: {exc}")
        return dev_id
    step("2 add_operator_statement", res2.get("qa_notified") is True, json.dumps(res2))
    return dev_id


def poll_draft(dev_id: str, timeout_s: int = 240) -> None:
    client = sv._require_client()
    start = time.time()
    row = {}
    while time.time() - start < timeout_s:
        row = (
            client.table("deviations").select("id,status,report_markdown").eq("id", dev_id)
            .limit(1).execute().data or [{}]
        )[0]
        print(f"   t+{int(time.time() - start):>3}s status={row.get('status')}", flush=True)
        if row.get("status") == "draft_ready":
            break
        time.sleep(10)
    ok = row.get("status") == "draft_ready"
    step("3 Grok Bot draft_ready", ok, f"final status={row.get('status')}")
    if ok:
        print("----- report (first 40 lines) -----")
        print("\n".join((row.get("report_markdown") or "").splitlines()[:40]))
        print("-----------------------------------")


def mcp_call(url: str, method: str, params: dict, rid: int) -> dict:
    body = json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        text = r.read().decode("utf-8")
    if text.lstrip().startswith("{"):
        return json.loads(text)
    for line in text.splitlines():  # SSE framing
        if line.startswith("data:"):
            return json.loads(line[5:].strip())
    raise ValueError(f"unexpected MCP response: {text[:200]}")


def check_mcp(url: str, dev_id: str | None) -> None:
    try:
        tools = mcp_call(url, "tools/list", {}, 1)
        names = [t["name"] for t in tools.get("result", {}).get("tools", [])]
        step("4 MCP tools/list", bool(names), ", ".join(names) or json.dumps(tools)[:300])
    except Exception as exc:
        step("4 MCP tools/list", False, f"{type(exc).__name__}: {exc}")
        return
    if not dev_id:
        return
    try:
        got = mcp_call(url, "tools/call", {"name": "get_deviation", "arguments": {"deviation_id": dev_id}}, 2)
        res = got.get("result", {})
        text = " ".join(c.get("text", "") for c in res.get("content", []))
        step("5 MCP get_deviation", not res.get("isError") and dev_id in text, text[:300].replace("\n", " "))
    except Exception as exc:
        step("5 MCP get_deviation", False, f"{type(exc).__name__}: {exc}")


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--deviation")
    ap.add_argument("--skip-poll", action="store_true")
    ap.add_argument("--mcp", default="http://localhost:8787/mcp")
    args = ap.parse_args()

    await check_lookup_sop()
    dev_id = args.deviation or await run_agent_steps()
    if dev_id and not args.skip_poll:
        await asyncio.to_thread(poll_draft, dev_id)
    check_mcp(args.mcp, dev_id)

    print("\n=== summary ===")
    for name, ok, _ in RESULTS:
        print(f"{'PASS' if ok else 'FAIL'}  {name}")
    print(f"deviation: {dev_id}")
    return 0 if RESULTS and all(ok for _, ok, _ in RESULTS) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
