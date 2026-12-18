"""Sterivox – Percept-1 (Mazed) voice + camera agent on LiveKit.

The agent talks, sees the particle counter, and lets CODE decide OK / ALERT / ACTION.
Confirmed readings are stored in Supabase. classify() owns the limit check.

Run:  python agent.py dev     (console mode is NOT supported by Percept-1)
"""
import asyncio
import json
import logging
import os
import random
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    ToolError,
    cli,
    function_tool,
)
from livekit.plugins import mazed

HERE = Path(__file__).resolve().parent
# One .env for the whole repo (repo root) + optional local overrides.
load_dotenv(HERE.parent / ".env")
load_dotenv(HERE / ".env.local", override=True)

logger = logging.getLogger("sterivox")

# --- Code decides: EU GMP Annex 1 "in operation" limits (same values as the Supabase seed).
# Startup replaces these with rows from `limits` and `zones` when Supabase is reachable.
LIMITS = {
    #       alert_0_5um, action_0_5um, action_5um
    "A": (2_000, 3_520, 29),
    "B": (200_000, 352_000, 2_930),
    "C": (2_000_000, 3_520_000, 29_300),
}
ZONES = {  # zone id -> grade (from the Supabase seed)
    "FL-02-needle": "A",
    "FL-02-stopper": "A",
    "FILL-ROOM": "B",
    "AIRLOCK-B": "B",
    "PREP-C": "C",
}

_client = None
# One Grok Bot webhook per deviation: either the operator statement, or this wait.
STATEMENT_WAIT_S = 90
_webhook_sent: set[str] = set()
_webhook_ok: set[str] = set()
_pending_webhooks: dict[str, asyncio.Task] = {}
_webhook_lock: asyncio.Lock | None = None


def classify(grade: str, um_0_5: int, um_5: int) -> str:
    alert, action, action5 = LIMITS[grade]
    if um_0_5 >= action or um_5 >= action5:
        return "ACTION"
    if um_0_5 >= alert:
        return "ALERT"
    return "OK"


def _safe_err(exc: BaseException) -> str:
    """Short error text for logs. Drops anything that looks like a credential."""
    text = f"{type(exc).__name__}: {exc}"
    if "eyJ" in text or "bearer " in text.lower() or "service_role" in text.lower():
        return type(exc).__name__
    return text[:300]


def _supabase():
    """Sync Supabase client. None when the repo-root env is not configured."""
    global _client
    url = (os.getenv("SUPABASE_URL") or "").strip()
    key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not url or not key:
        return None
    if _client is None:
        from supabase import create_client

        _client = create_client(url, key)
    return _client


def _require_client():
    client = _supabase()
    if client is None:
        raise ToolError("The readings database isn't configured. Please call QA.")
    return client


def load_zones_and_limits() -> None:
    """Replace ZONES and LIMITS from Supabase. Keep the built-in dicts if that fails."""
    global ZONES, LIMITS
    client = _supabase()
    if client is None:
        logger.warning("Supabase is not configured; using built-in zones and limits")
        return
    try:
        zone_rows = client.table("zones").select("id,grade").execute().data or []
        limit_rows = (
            client.table("limits")
            .select("grade,alert_0_5um,action_0_5um,action_5um")
            .execute()
            .data
            or []
        )
    except Exception as exc:
        logger.error("could not load zones and limits (%s); using built-in values", _safe_err(exc))
        return

    zones = {
        str(row["id"]): str(row["grade"])
        for row in zone_rows
        if row.get("id") and row.get("grade")
    }
    limits: dict[str, tuple[int, int, int]] = {}
    for row in limit_rows:
        grade = row.get("grade")
        alert, action, action5 = row.get("alert_0_5um"), row.get("action_0_5um"), row.get("action_5um")
        if grade is None or alert is None or action is None or action5 is None:
            continue
        limits[str(grade)] = (int(alert), int(action), int(action5))
    if zones:
        ZONES = zones
    if limits:
        LIMITS = limits
    logger.info("zones and limits ready (%d zones, %d grades)", len(ZONES), len(LIMITS))


async def _db(fn):
    """Run a sync Supabase call off the event loop. ToolError stays spoken-friendly."""
    try:
        return await asyncio.to_thread(fn)
    except ToolError:
        raise
    except Exception as exc:
        logger.error("database call failed (%s)", _safe_err(exc))
        raise ToolError("I couldn't reach the readings database. Please try again or call QA.") from exc


def _match_zone(zone: str) -> str:
    key = zone.strip().lower().replace(" ", "-")
    match = next((z for z in ZONES if z.lower() == key), None)
    if match is None:
        raise ToolError(f"Unknown zone '{zone}'. Known zones: {', '.join(ZONES)}.")
    return match


def _count(label: str, value: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ToolError(f"I need a whole number for the {label} count.") from None
    if number < 0:
        raise ToolError(f"The {label} count can't be negative.")
    return number


def _source(source: str) -> str:
    cleaned = (source or "").strip().lower()
    if cleaned not in {"camera", "voice"}:
        raise ToolError("Tell me whether that reading came from the camera or from voice.")
    return cleaned


@function_tool
async def log_reading(
    zone: str,
    um_0_5: int,
    um_5: int,
    source: str = "voice",
    operator_id: str = "OP-07",
) -> dict:
    """Log a confirmed particle-counter reading. Code compares it to the EU GMP Annex 1 limits.
    Call this only after the operator has confirmed the numbers.

    Args:
        zone: zone id, one of FL-02-needle, FL-02-stopper, FILL-ROOM, AIRLOCK-B, PREP-C
        um_0_5: particles >= 0.5 micron per cubic metre
        um_5: particles >= 5 micron per cubic metre
        source: camera when the numbers were read from the display, voice when the operator spoke them
        operator_id: operator badge, default OP-07
    """
    match = _match_zone(zone)
    grade = ZONES[match]
    if grade not in LIMITS:
        raise ToolError(f"Grade {grade} has no particle limits. Please call QA.")
    um05 = _count("0.5 micron", um_0_5)
    um5 = _count("5 micron", um_5)
    src = _source(source)
    operator = (operator_id or "").strip() or "OP-07"
    status = classify(grade, um05, um5)
    alert, action, action5 = LIMITS[grade]

    def _insert():
        client = _require_client()
        res = (
            client.table("readings")
            .insert(
                {
                    "zone_id": match,
                    "um_0_5": um05,
                    "um_5": um5,
                    "status": status,
                    "operator_id": operator,
                    "source": src,
                }
            )
            .execute()
        )
        rows = res.data or []
        if not rows or rows[0].get("id") is None:
            raise ToolError("I couldn't save that reading. Please try again or call QA.")
        rid = rows[0]["id"]
        dev = _insert_deviation(client, rid, match) if status == "ACTION" else None
        return rid, dev

    reading_id, dev_id = await _db(_insert)
    logger.info("log_reading %s grade %s: %s / %s -> %s id=%s dev=%s", match, grade, um05, um5, status, reading_id, dev_id)
    result = {
        "reading_id": reading_id,
        "zone": match,
        "grade": grade,
        "status": status,
        "limits": {"alert_0_5um": alert, "action_0_5um": action, "action_5um": action5},
    }
    if dev_id:
        reading = {"id": reading_id, "um_0_5": um05, "um_5": um5, "status": status}
        _arm_statement_timeout(dev_id, _webhook_payload(dev_id, reading, match))
        result["deviation_id"] = dev_id
        result["deviation_opened"] = True
    return result


def _webhook_lock_for_loop() -> asyncio.Lock:
    global _webhook_lock
    if _webhook_lock is None:
        _webhook_lock = asyncio.Lock()
    return _webhook_lock


def _post_grokbot(payload: dict) -> bool:
    """POST exactly like setup check 07: Bearer key, JSON body. Never raises."""
    enabled = os.getenv("GROKBOT_ENABLED")
    if enabled is not None and enabled.strip().lower() in {"0", "false", "no", "off"}:
        logger.info("grok bot webhook disabled")
        return False
    url = (os.getenv("GROKBOT_WEBHOOK_URL") or "").strip()
    key = (os.getenv("GROKBOT_WEBHOOK_KEY") or "").strip()
    if not url or not key:
        logger.warning("grok bot webhook skipped; endpoint is not configured")
        return False
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            res.read()
            return res.status == 200
    except urllib.error.HTTPError as exc:
        logger.warning("grok bot webhook HTTP %s", exc.code)
        return False
    except Exception as exc:
        logger.warning("grok bot webhook failed (%s)", type(exc).__name__)
        return False


def _webhook_payload(deviation_id: str, reading: dict, zone: str) -> dict:
    grade = ZONES.get(zone)
    alert, action, action5 = LIMITS.get(grade, (None, None, None))
    return {
        "event": "deviation_opened",
        "deviation_id": deviation_id,
        "zone": zone,
        "grade": grade,
        "reading": {
            "reading_id": reading["id"],
            "um_0_5": reading["um_0_5"],
            "um_5": reading["um_5"],
            "status": reading["status"],
        },
        "limits": {"alert_0_5um": alert, "action_0_5um": action, "action_5um": action5},
        "status_decided_by": "code (EU GMP Annex 1 limits)",
        "instructions": "Investigate with get_deviation(deviation_id) and save a DRAFT with save_report.",
    }


async def notify_qa_once(deviation_id: str, payload: dict) -> bool:
    """Fire the Grok Bot webhook at most once. A failed POST does not raise."""
    async with _webhook_lock_for_loop():
        if deviation_id in _webhook_sent:
            return deviation_id in _webhook_ok
        _webhook_sent.add(deviation_id)
        task = _pending_webhooks.pop(deviation_id, None)
    if task is not None and task is not asyncio.current_task():
        task.cancel()
    try:
        ok = await asyncio.to_thread(_post_grokbot, payload)
    except Exception as exc:
        logger.warning("grok bot webhook failed (%s)", type(exc).__name__)
        ok = False
    if ok:
        _webhook_ok.add(deviation_id)
    return ok


async def _webhook_if_no_statement(deviation_id: str, payload: dict) -> None:
    try:
        await asyncio.sleep(STATEMENT_WAIT_S)
        await notify_qa_once(deviation_id, payload)
    except asyncio.CancelledError:
        return


def _arm_statement_timeout(deviation_id: str, payload: dict) -> None:
    current = _pending_webhooks.get(deviation_id)
    if current is not None and not current.done():
        return
    _pending_webhooks[deviation_id] = asyncio.create_task(
        _webhook_if_no_statement(deviation_id, payload)
    )


def _insert_deviation(client, rid: int, zone: str) -> str:
    """Insert a deviation row with a fresh DEV-26-xxxx id (retries on id collision)."""
    last_error: BaseException | None = None
    for _ in range(6):
        dev_id = f"DEV-26-{random.randint(0, 9999):04d}"
        try:
            res = (
                client.table("deviations")
                .insert({"id": dev_id, "reading_id": rid, "zone_id": zone, "status": "open"})
                .execute()
            )
        except Exception as exc:
            if "23505" in str(exc) or "duplicate" in str(exc).lower():
                last_error = exc
                continue
            raise
        if res.data:
            return dev_id
    if last_error is not None:
        logger.error("deviation id collision (%s)", _safe_err(last_error))
    raise ToolError("I couldn't open a deviation number. Please try again or call QA.")


@function_tool
async def open_deviation(reading_id: int, zone: str) -> dict:
    """Open a deviation for an action-limit reading. Inserts only; QA is notified when the
    operator's statement is saved, or 90 seconds later if they don't answer.

    Args:
        reading_id: id returned by log_reading
        zone: zone id for that reading
    """
    match = _match_zone(zone)
    try:
        rid = int(reading_id)
    except (TypeError, ValueError):
        raise ToolError("I need the reading number before I can open a deviation.") from None
    if rid < 1:
        raise ToolError("I need the reading number before I can open a deviation.")

    def _insert():
        client = _require_client()
        got = (
            client.table("readings")
            .select("id,zone_id,um_0_5,um_5,status")
            .eq("id", rid)
            .limit(1)
            .execute()
        )
        rows = got.data or []
        if not rows:
            raise ToolError("I couldn't find that reading. Please log the particle count again.")
        reading = rows[0]
        if str(reading.get("zone_id")) != match:
            raise ToolError("That reading is for a different zone. Please log it again.")
        return _insert_deviation(client, rid, match), reading

    dev_id, reading = await _db(_insert)
    _arm_statement_timeout(dev_id, _webhook_payload(dev_id, reading, match))
    logger.info("open_deviation %s reading %s zone %s", dev_id, rid, match)
    return {
        "deviation_id": dev_id,
        "reading_id": rid,
        "zone": match,
        "status": "open",
    }


@function_tool
async def add_operator_statement(deviation_id: str, statement: str) -> dict:
    """Save the operator's account of an open deviation, then notify QA.
    Call this with their answer after open_deviation.

    Args:
        deviation_id: id returned by open_deviation, for example DEV-26-0142
        statement: what the operator said, in their own words
    """
    dev_id = (deviation_id or "").strip()
    text = (statement or "").strip()
    if not dev_id:
        raise ToolError("I need the deviation number before I can save that.")
    if not text:
        raise ToolError("Tell me what happened, and I will save it for QA.")

    def _save():
        client = _require_client()
        updated = (
            client.table("deviations")
            .update({"operator_statement": text})
            .eq("id", dev_id)
            .execute()
        )
        rows = updated.data or []
        if not rows:
            raise ToolError("I couldn't find that deviation. Please call QA.")
        row = rows[0]
        reading = None
        reading_id = row.get("reading_id")
        if reading_id is not None:
            got = (
                client.table("readings")
                .select("id,zone_id,um_0_5,um_5,status")
                .eq("id", reading_id)
                .limit(1)
                .execute()
            )
            found = got.data or []
            if found:
                reading = found[0]
        return row, reading

    row, reading = await _db(_save)
    zone = row.get("zone_id") or (reading or {}).get("zone_id")
    notified = False
    if reading is not None and zone:
        notified = await notify_qa_once(dev_id, _webhook_payload(dev_id, reading, str(zone)))
    else:
        logger.warning("deviation %s saved without a reading; webhook skipped", dev_id)
    logger.info("add_operator_statement %s qa_notified=%s", dev_id, notified)
    return {"deviation_id": dev_id, "saved": True, "qa_notified": notified}


@function_tool
async def log_intervention(zone: str, kind: str, glove_port: str = "") -> dict:
    """Record an intervention the operator just reported.

    Args:
        zone: zone id, one of FL-02-needle, FL-02-stopper, FILL-ROOM, AIRLOCK-B, PREP-C
        kind: what happened, for example stopper jam
        glove_port: glove port if they named one, for example GP-3
    """
    match = _match_zone(zone)
    reason = (kind or "").strip()
    if not reason:
        raise ToolError("Tell me what kind of intervention it was.")
    if len(reason) > 300:
        raise ToolError("Keep the intervention reason short, then I can log it.")
    port = (glove_port or "").strip() or None

    def _insert():
        client = _require_client()
        row = {
            "zone_id": match,
            "kind": reason,
            "operator_id": "OP-07",
            "happened_at": datetime.now(timezone.utc).isoformat(),
        }
        if port:
            row["glove_port"] = port
        res = client.table("interventions").insert(row).execute()
        rows = res.data or []
        if not rows or rows[0].get("id") is None:
            raise ToolError("I couldn't save that intervention. Please try again or call QA.")
        return rows[0]["id"]

    intervention_id = await _db(_insert)
    logger.info("log_intervention %s %s port=%s id=%s", match, reason, port, intervention_id)
    return {
        "intervention_id": intervention_id,
        "zone": match,
        "kind": reason,
        "glove_port": port,
    }


INSTRUCTIONS = """You are Sterivox, the hands-free QA assistant on a tablet inside a pharmaceutical
cleanroom (Fill Suite 2, filling line FL-02). The people talking to you are gowned aseptic operators:
they cannot type, so everything happens by voice and camera.

How you speak: short, clear sentences. Say numbers plainly ("four thousand one hundred eighty per cubic metre").

You can see the operator's camera or screen share. When they say "particle count", "look at this" or
"read the counter", LOOK at the video: the particle counter display shows two rows, 0.5 micron and
5.0 micron, with a big number on the right of each row (particles per cubic metre).

Readings: when the operator says "particle count" and names a zone, or holds the particle counter up
to the camera, read the two values from the display (0.5 micron and 5 micron, particles per cubic metre)
or from what they say. Always confirm before logging: "I read X at 0.5 micron and Y at 5 micron for
<zone>. Correct?" Never guess a number: if the display is blurry or cut off, ask them to hold it closer
and steadier. If they didn't say the zone, ask for it.

Limits: after the operator confirms, call log_reading. Pass source "camera" when the numbers came from
the display, and "voice" when the operator spoke them. You never decide pass or fail yourself;
you repeat the status the tool returned.
- OK: "Logged, within limits."
- ALERT: say it is above the alert limit and ask for a repeat measurement in 5 minutes.
- ACTION: log_reading has already opened a deviation (deviation_id in the result). Say clearly that it
  is an action-limit excursion, give the deviation number, say QA is being notified, and ask:
  "Was there any intervention or event in the last 10 minutes?" Save their answer with
  add_operator_statement, then say "Thank you, QA has it."
Keep every reply to one or two short sentences.

Interventions: when the operator reports an intervention (the line, the reason, and a glove port
if they name one), call log_intervention.

Never tell an operator to release, reject or restart a batch: that is QA's decision.
Never invent SOP steps, limits or data."""

KEYTERMS = [
    "Sterivox", "Annex 1", "GMP", "FL-02", "needle zone", "stopper bowl", "RABS",
    "Grade A", "Grade B", "micron", "particle count", "alert limit", "action limit",
    "deviation", "CAPA", "SOP", "glove port", "airlock",
]

server = AgentServer()


# No agent_name -> automatic dispatch: the agent joins every new room,
# so the LiveKit Agents Playground works without extra config.
@server.rtc_session()
async def entrypoint(ctx: JobContext):
    await ctx.connect()
    await asyncio.to_thread(load_zones_and_limits)

    session = AgentSession(
        llm=mazed.realtime.RealtimeModel(voice="sophie", keyterms=KEYTERMS)
    )

    @session.on("error")
    def _on_error(ev):
        logger.error("session error: %s", ev.error)

    @session.on("function_tools_executed")
    def _on_tools(ev):
        logger.info("tools executed: %s", [c.name for c in ev.function_calls])

    @session.on("close")
    def _on_close(ev):
        logger.info("session closed: %s", ev.reason)

    await session.start(
        agent=Agent(
            instructions=INSTRUCTIONS,
            tools=[log_reading, add_operator_statement, log_intervention],
        ),
        room=ctx.room,
    )
    await session.generate_reply(
        instructions="Introduce yourself in one sentence as Sterivox and say the operator can "
        "say 'particle count' and show the counter to the camera."
    )


if __name__ == "__main__":
    cli.run_app(server)
