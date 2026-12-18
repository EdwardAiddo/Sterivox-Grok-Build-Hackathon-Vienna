"""Sterivox – Percept-1 (Mazed) voice + camera agent on LiveKit.

The agent talks, sees the particle counter, and lets CODE decide OK / ALERT / ACTION.
Confirmed readings are stored in Supabase. classify() owns the limit check.

Run:  python agent.py dev     (console mode is NOT supported by Percept-1)
"""
import asyncio
import logging
import os
from pathlib import Path
from typing import Literal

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
    source: Literal["camera", "voice"] = "voice",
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
        return rows[0]["id"]

    reading_id = await _db(_insert)
    logger.info("log_reading %s grade %s: %s / %s -> %s id=%s", match, grade, um05, um5, status, reading_id)
    return {
        "reading_id": reading_id,
        "zone": match,
        "grade": grade,
        "status": status,
        "limits": {"alert_0_5um": alert, "action_0_5um": action, "action_5um": action5},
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
- ACTION: say clearly that it is an action-limit excursion, that QA must be notified, and ask:
  "Was there any intervention or event in the last 10 minutes?"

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

    @session.on("close")
    def _on_close(ev):
        logger.info("session closed: %s", ev.reason)

    await session.start(
        agent=Agent(instructions=INSTRUCTIONS, tools=[log_reading]),
        room=ctx.room,
    )
    await session.generate_reply(
        instructions="Introduce yourself in one sentence as Sterivox and say the operator can "
        "say 'particle count' and show the counter to the camera."
    )


if __name__ == "__main__":
    cli.run_app(server)
