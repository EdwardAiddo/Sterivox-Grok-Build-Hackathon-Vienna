"""Sterivox – step 1: Percept-1 (Mazed) voice + camera agent on LiveKit.

Goal of step 1: the agent talks, sees the particle counter on the camera,
reads the numbers back and lets CODE decide OK / ALERT / ACTION.
No database yet (that's step 2).

Run:  python agent.py dev     (console mode is NOT supported by Percept-1)
"""
import logging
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
# Step 2 will read these from Supabase table `limits`.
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


def classify(grade: str, um_0_5: int, um_5: int) -> str:
    alert, action, action5 = LIMITS[grade]
    if um_0_5 >= action or um_5 >= action5:
        return "ACTION"
    if um_0_5 >= alert:
        return "ALERT"
    return "OK"


@function_tool
async def check_reading(zone: str, um_0_5: int, um_5: int) -> dict:
    """Check a confirmed particle-counter reading against the EU GMP Annex 1 limits.
    Call this only after the operator has confirmed the numbers.

    Args:
        zone: zone id, one of FL-02-needle, FL-02-stopper, FILL-ROOM, AIRLOCK-B, PREP-C
        um_0_5: particles >= 0.5 micron per cubic metre
        um_5: particles >= 5 micron per cubic metre
    """
    match = next((z for z in ZONES if z.lower() == zone.strip().lower().replace(" ", "-")), None)
    if match is None:
        raise ToolError(f"Unknown zone '{zone}'. Known zones: {', '.join(ZONES)}.")
    grade = ZONES[match]
    status = classify(grade, um_0_5, um_5)
    alert, action, action5 = LIMITS[grade]
    logger.info("check_reading %s grade %s: %s / %s -> %s", match, grade, um_0_5, um_5, status)
    return {
        "zone": match,
        "grade": grade,
        "status": status,
        "limits": {"alert_0_5um": alert, "action_0_5um": action, "action_5um": action5},
        "logged": False,  # step 2 will write to Supabase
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
or from what they say. Always confirm before checking: "I read X at 0.5 micron and Y at 5 micron for
<zone>. Correct?" Never guess a number: if the display is blurry or cut off, ask them to hold it closer
and steadier. If they didn't say the zone, ask for it.

Limits: after the operator confirms, call check_reading. You never decide pass or fail yourself;
you repeat the status the tool returned.
- OK: "Within limits."
- ALERT: say it is above the alert limit and ask for a repeat measurement in 5 minutes.
- ACTION: say clearly that it is an action-limit excursion, that QA must be notified, and ask:
  "Was there any intervention or event in the last 10 minutes?"
Readings are not saved yet in this version; if asked, say logging is coming next.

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
        agent=Agent(instructions=INSTRUCTIONS, tools=[check_reading]),
        room=ctx.room,
    )
    await session.generate_reply(
        instructions="Introduce yourself in one sentence as Sterivox and say the operator can "
        "say 'particle count' and show the counter to the camera."
    )


if __name__ == "__main__":
    cli.run_app(server)
