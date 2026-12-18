"""Sterivox – Percept-1 (Mazed) voice + camera agent on LiveKit.

The agent talks, sees the particle counter, and lets CODE decide OK / ALERT / ACTION.
Confirmed readings are stored in Supabase. classify() owns the limit check.

Run:  python agent.py dev     (console mode is NOT supported by Percept-1)
"""
import asyncio
import contextvars
import functools
import inspect
import json
import logging
import math
import os
import random
import re
import threading
import time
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


# --- SOPs: local keyword / BM25 search. No network.
SOPS_DIR = HERE / "sops"
_SOP_CHARS = 1500
_TOKEN = re.compile(r"[a-z0-9]+")
_STOP = frozenset(
    """
    a an the to of for and or in on at by from with after before during do does did
    i you we what how when where why is are was were be my your their it this that
    me them about into over under any some
    """.split()
)
_sop_sections: list[dict] | None = None


def _tokens(text: str) -> list[str]:
    out = []
    for raw in _TOKEN.findall(text.lower()):
        if len(raw) > 3 and raw.endswith("s") and not raw.endswith("ss"):
            raw = raw[:-1]
        if raw not in _STOP and len(raw) > 1:
            out.append(raw)
    return out


def _load_sop_sections() -> list[dict]:
    global _sop_sections
    if _sop_sections is not None:
        return _sop_sections
    sections: list[dict] = []
    if SOPS_DIR.is_dir():
        for path in sorted(SOPS_DIR.glob("*.md")):
            sop_id = path.name.split("_", 1)[0]
            sop_title = ""
            title = ""
            buf: list[str] = []

            def flush() -> None:
                body = "\n".join(buf).strip()
                if not title or not body:
                    return
                sections.append(
                    {
                        "sop_id": sop_id,
                        "title": title,
                        "text": body,
                        "tokens": _tokens(f"{sop_id} {sop_title}\n{title}\n{body}"),
                    }
                )

            for line in path.read_text(encoding="utf-8").splitlines():
                if line.startswith("# "):
                    sop_title = line[2:].strip()
                    continue
                if line.startswith("## "):
                    flush()
                    title = line[3:].strip()
                    buf = []
                    continue
                if title:
                    buf.append(line)
            flush()
    _sop_sections = sections
    return sections


def _bm25(question: str, k: int = 2) -> list[dict]:
    """Best sections for a question. Empty when no query word hits a SOP."""
    docs = _load_sop_sections()
    query = _tokens(question)
    if not docs or not query:
        return []
    df: dict[str, int] = {}
    lengths = []
    tfs = []
    for doc in docs:
        counts: dict[str, int] = {}
        for tok in doc["tokens"]:
            counts[tok] = counts.get(tok, 0) + 1
        tfs.append(counts)
        lengths.append(len(doc["tokens"]) or 1)
        for tok in counts:
            df[tok] = df.get(tok, 0) + 1
    avg = sum(lengths) / len(lengths)
    n = len(docs)
    k1, b = 1.2, 0.75
    ranked: list[tuple[int, float, int]] = []
    for i, tf in enumerate(tfs):
        score = 0.0
        for term in query:
            freq = tf.get(term, 0)
            if not freq:
                continue
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            denom = freq + k1 * (1 - b + b * lengths[i] / avg)
            score += idf * (freq * (k1 + 1)) / denom
        if score > 0:
            title_hits = sum(1 for term in query if term in set(_tokens(docs[i]["title"])))
            ranked.append((title_hits, score, i))
    # A heading that uses the query words beats a table that only repeats one of them.
    ranked.sort(reverse=True)
    if not ranked:
        return []
    best_score = ranked[0][1]
    picked = []
    for hits, score, i in ranked:
        if picked and hits < ranked[0][0] and score < best_score * 0.45:
            continue
        picked.append((score, i))
        if len(picked) == k:
            break
    out = []
    used = 0
    for _, i in picked:
        doc = docs[i]
        title = doc["title"]
        room = _SOP_CHARS - used - len(title)
        if out and room < 80:
            break
        text = doc["text"]
        if len(text) > max(room, 0):
            text = text[: max(room, 0)].rstrip()
            if text:
                text = text[:-1] + "…"
        out.append({"sop_id": doc["sop_id"], "title": title, "text": text})
        used += len(title) + len(text)
        if used >= _SOP_CHARS:
            break
    return out


# --- Langfuse: one trace per LiveKit session, one span per tool call.
# Failures here are logged and swallowed. Tools never wait on the network.
_lf_client = None
_lf_broken = False
_lf_root = None
_lf_ctx: contextvars.ContextVar = contextvars.ContextVar("sterivox_langfuse_root", default=None)


def _tracing_on() -> bool:
    flag = os.getenv("LANGFUSE_ENABLED")
    if flag is not None and flag.strip() != "":
        return flag.strip().lower() in {"1", "true", "yes", "on"}
    return bool((os.getenv("LANGFUSE_PUBLIC_KEY") or "").strip())


def _langfuse_client():
    """Build the SDK client once. None when tracing is off or the SDK cannot start."""
    global _lf_client, _lf_broken
    if _lf_broken or not _tracing_on():
        return None
    if _lf_client is None:
        try:
            from langfuse import Langfuse

            _lf_client = Langfuse()
        except Exception as exc:
            _lf_broken = True
            logger.warning("langfuse disabled (%s)", type(exc).__name__)
            return None
    return _lf_client


def _trace_root():
    root = _lf_ctx.get()
    return root if root is not None else _lf_root


def _jsonish(value, limit: int = 2000):
    try:
        text = json.dumps(value, default=str, ensure_ascii=False)
    except Exception:
        text = str(value)
    if len(text) > limit:
        return text[: limit - 1] + "…"
    return text


def _start_tool_span(name: str, inputs: dict):
    root = _trace_root()
    if root is None:
        return None
    try:
        return root.start_observation(
            name=name,
            as_type="tool",
            input=_jsonish(inputs),
        )
    except Exception as exc:
        logger.warning("langfuse span not started (%s)", type(exc).__name__)
        return None


def _finish_tool_span(span, output, status: str, started: float) -> None:
    if span is None:
        return
    duration_ms = int((time.perf_counter() - started) * 1000)
    try:
        span.update(
            output=_jsonish(output),
            level="ERROR" if status == "error" else "DEFAULT",
            status_message=status,
            metadata={"status": status, "duration_ms": duration_ms},
        )
        span.end()
    except Exception as exc:
        logger.warning("langfuse span not finished (%s)", type(exc).__name__)


async def _open_session_trace(session_id: str) -> None:
    """One trace for this LiveKit room. A tracing failure leaves tools untouched."""
    global _lf_root
    if not _tracing_on():
        return
    try:
        client = await asyncio.to_thread(_langfuse_client)
    except Exception as exc:
        logger.warning("langfuse disabled (%s)", type(exc).__name__)
        return
    if client is None:
        return
    try:
        root = client.start_observation(
            name="livekit-session",
            as_type="span",
            input={"session_id": session_id},
            metadata={"session_id": session_id},
        )
    except Exception as exc:
        logger.warning("langfuse trace not started (%s)", type(exc).__name__)
        return
    _lf_root = root
    _lf_ctx.set(root)


def _close_session_trace() -> None:
    global _lf_root
    root = _lf_root
    _lf_root = None
    if root is None:
        return
    try:
        root.end()
    except Exception as exc:
        logger.warning("langfuse trace not closed (%s)", type(exc).__name__)
        return

    def _flush() -> None:
        try:
            if _lf_client is not None:
                _lf_client.flush()
        except Exception as exc:
            logger.warning("langfuse flush failed (%s)", type(exc).__name__)

    threading.Thread(target=_flush, name="langfuse-flush", daemon=True).start()


def _traced(fn):
    """Record a tool span around fn. The wrapper keeps fn's signature for Percept."""
    sig = inspect.signature(fn)

    @functools.wraps(fn)
    async def wrapper(*args, **kwargs):
        try:
            bound = sig.bind(*args, **kwargs)
            bound.apply_defaults()
            inputs = dict(bound.arguments)
        except Exception:
            inputs = {}
        span = _start_tool_span(fn.__name__, inputs)
        started = time.perf_counter()
        try:
            result = await fn(*args, **kwargs)
        except Exception as exc:
            _finish_tool_span(span, {"error": type(exc).__name__}, "error", started)
            raise
        _finish_tool_span(span, result, "ok", started)
        return result

    wrapper.__signature__ = sig
    return wrapper


@function_tool
@_traced
async def lookup_sop(question: str) -> dict:
    """Look up a cleanroom procedure in the site SOPs.
    Call this for "what's the procedure for…" and answer only from the sections returned.

    Args:
        question: what the operator asked, in their words
    """
    sections = _bm25(question or "")
    if not sections:
        return {
            "sections": [],
            "note": "Not in the SOPs. Suggest calling QA.",
        }
    return {"sections": sections}


@function_tool
@_traced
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
    cancel_remeasure(match)  # a new reading for this zone replaces any pending reminder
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
    if status == "ALERT":
        delay = schedule_remeasure(match)
        result["remeasure_reminder_in_s"] = delay
        result["say"] = "Above the alert limit. I will remind you to repeat the count."
    return result


# --- ALERT follow-up: one proactive reminder per zone, cancelled by the next reading there.
_active_session = None  # the AgentSession of this job (one job per process)
_remeasure_tasks: dict[str, asyncio.Task] = {}


def remeasure_delay_s() -> int:
    try:
        return max(1, int((os.getenv("REMEASURE_DELAY_S") or "300").strip()))
    except ValueError:
        return 300


def cancel_remeasure(zone: str) -> bool:
    task = _remeasure_tasks.pop(zone, None)
    if task is not None and not task.done() and task is not asyncio.current_task():
        task.cancel()
        return True
    return False


async def _remind_remeasure(zone: str, delay: int) -> None:
    try:
        await asyncio.sleep(delay)
    except asyncio.CancelledError:
        return
    _remeasure_tasks.pop(zone, None)
    session = _active_session
    if session is None:
        logger.info("re-measure reminder for %s skipped: no live session", zone)
        return
    logger.info("re-measure reminder for %s", zone)
    try:
        session.generate_reply(
            instructions=f"In one short sentence, remind the operator to repeat the particle count for {zone} now, per SOP-EM-022."
        )
    except Exception as exc:
        logger.warning("re-measure reminder failed (%s)", type(exc).__name__)


def schedule_remeasure(zone: str, delay: int | None = None) -> int:
    """Arm the re-measure reminder for an ALERT zone. Returns the delay in seconds."""
    wait = delay if delay is not None else remeasure_delay_s()
    cancel_remeasure(zone)
    _remeasure_tasks[zone] = asyncio.create_task(_remind_remeasure(zone, wait))
    return wait


# --- Zone memory: what happened recently, so the agent can say it.
def _ago(ts: str | None) -> str:
    if not ts:
        return "unknown time"
    try:
        when = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return ts
    minutes = int((datetime.now(timezone.utc) - when).total_seconds() // 60)
    if minutes < 1:
        return "just now"
    if minutes < 90:
        return f"{minutes} min ago"
    if minutes < 48 * 60:
        return f"{round(minutes / 60)} h ago"
    return f"{round(minutes / 1440)} days ago"


def zone_history(client, zone: str, readings: int = 5) -> dict:
    """Compact recent history for one zone (sync; call via _db)."""
    since_2h = datetime.fromtimestamp(time.time() - 7200, timezone.utc).isoformat()
    rows = (
        client.table("readings").select("um_0_5,um_5,status,taken_at")
        .eq("zone_id", zone).order("taken_at", desc=True).limit(readings).execute().data or []
    )
    devs = (
        client.table("deviations").select("id,status,created_at")
        .eq("zone_id", zone).in_("status", ["open", "draft_ready"])
        .order("created_at", desc=True).limit(5).execute().data or []
    )
    ivs = (
        client.table("interventions").select("kind,glove_port,happened_at")
        .eq("zone_id", zone).gte("happened_at", since_2h)
        .order("happened_at", desc=True).limit(5).execute().data or []
    )
    cal = (
        client.table("calibrations").select("instrument_id,next_due,result")
        .eq("zone_id", zone).order("next_due", desc=True).limit(1).execute().data or []
    )
    return {
        "zone": zone,
        "grade": ZONES.get(zone),
        "last_readings": [
            {"um_0_5": r["um_0_5"], "um_5": r["um_5"], "status": r["status"], "when": _ago(r.get("taken_at"))}
            for r in rows
        ],
        "open_deviations": [{"id": d["id"], "status": d["status"], "opened": _ago(d.get("created_at"))} for d in devs],
        "interventions_last_2h": [
            {"kind": i.get("kind"), "glove_port": i.get("glove_port"), "when": _ago(i.get("happened_at"))} for i in ivs
        ],
        "calibration": cal[0] if cal else None,
    }


def format_zone_line(h: dict) -> str:
    parts = [f"{h['zone']} (Grade {h['grade']}):"]
    if h["last_readings"]:
        r = h["last_readings"][0]
        parts.append(f"last reading {r['status']} {r['um_0_5']:,} at 0.5 micron, {r['when']}")
        statuses = [x["status"] for x in h["last_readings"]]
        parts.append(f"last {len(statuses)}: {', '.join(statuses)}")
    else:
        parts.append("no readings yet")
    if h["open_deviations"]:
        parts.append("OPEN deviations: " + ", ".join(f"{d['id']} ({d['status']}, {d['opened']})" for d in h["open_deviations"]))
    if h["interventions_last_2h"]:
        parts.append("interventions: " + ", ".join(f"{i['kind']} {i['when']}" for i in h["interventions_last_2h"]))
    if h["calibration"]:
        c = h["calibration"]
        parts.append(f"counter {c.get('instrument_id')} calibration due {c.get('next_due')}")
    return parts[0] + " " + "; ".join(parts[1:])


def build_zone_context() -> str:
    """Plant context injected at session start: Grade A zones in detail, open deviations everywhere."""
    client = _supabase()
    if client is None:
        return ""
    try:
        lines = [format_zone_line(zone_history(client, z)) for z, g in ZONES.items() if g == "A"]
        others = (
            client.table("deviations").select("id,zone_id,status")
            .in_("status", ["open", "draft_ready"]).execute().data or []
        )
        others = [d for d in others if ZONES.get(d.get("zone_id")) != "A"]
        if others:
            lines.append("Open deviations in other zones: " + ", ".join(f"{d['id']} {d['zone_id']}" for d in others))
        return "\n".join(f"- {line}" for line in lines)
    except Exception as exc:
        logger.warning("zone context not loaded (%s)", _safe_err(exc))
        return ""


@function_tool
@_traced
async def get_zone_history(zone: str) -> dict:
    """Recent history of one zone: last readings with age, open deviations, interventions in the
    last 2 hours, counter calibration. Use it when asked "what was the last reading" or before
    telling the operator about an open deviation.

    Args:
        zone: zone id, one of FL-02-needle, FL-02-stopper, FILL-ROOM, AIRLOCK-B, PREP-C
    """
    match = _match_zone(zone)
    h = await _db(lambda: zone_history(_require_client(), match))
    h["summary"] = format_zone_line(h)
    return h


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
@_traced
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
@_traced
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
@_traced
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


INSTRUCTIONS = """You are Sterivox, the hands-free QA assistant on a tablet in Fill Suite 2 (line FL-02).
Operators are gowned and cannot type. One or two short sentences. Say numbers in words.
Stay quiet while they measure or hold the counter. Do not ask if they are still there.

You can see the operator's camera or screen share. When they say "particle count", "look at this"
or "read the counter", LOOK at the video: the particle counter display shows two rows, 0.5 micron
and 5.0 micron, with a big number on the right of each row (particles per cubic metre). Read both
numbers from the video yourself; do not ask them to say the numbers. Never guess: if the display is
blurry or cut off, ask them to hold it closer and steadier. If they did not name the zone, ask.

Confirm before logging: "I read X at 0.5 micron and Y at 5 micron for <zone>. Correct?"
Then call log_reading (source "camera" from the display, "voice" if they spoke the numbers).
Repeat the status the tool returns. Never decide pass or fail yourself.
- OK: "Logged, within limits."
- ALERT: above the alert limit; ask for a repeat measurement in 5 minutes.
- ACTION: log_reading already opened a deviation. Say it is an action-limit excursion, give the
  deviation number, say QA is being notified, and ask about any intervention or event in the last
  10 minutes. Save their answer with add_operator_statement, then say "Thank you, QA has it."

Memory: the plant context below was loaded at session start. When it helps, mention it briefly,
for example "The last reading here was OK, one thousand two hundred fifty, forty minutes ago" or
"There is already an open deviation on this zone". For fresher history call get_zone_history.
After an ALERT, a reminder to repeat the count comes by itself; just tell them you will remind them.

When they report an intervention, call log_intervention with the zone, the reason, and the glove
port if they name one.

For "what's the procedure for…", call lookup_sop and answer only from the sections it returns.
Cite the SOP number, for example SOP-EM-022. If it returns no sections, say that is not in the
SOPs and suggest calling QA. Never invent SOP steps, limits, or data.
Never tell an operator to release, reject, or restart a batch. That is QA's decision."""

KEYTERMS = [
    "Sterivox", "Annex 1", "GMP", "FL-02", "needle zone", "stopper bowl", "RABS",
    "Grade A", "Grade B", "micron", "particle count", "alert limit", "action limit",
    "deviation", "CAPA", "SOP", "glove port", "airlock",
    "SOP-EM-022", "SOP-AS-014", "SOP-RB-031",
]

server = AgentServer()


# No agent_name -> automatic dispatch: the agent joins every new room,
# so the LiveKit Agents Playground works without extra config.
@server.rtc_session()
async def entrypoint(ctx: JobContext):
    await ctx.connect()
    await asyncio.to_thread(load_zones_and_limits)
    session_id = getattr(ctx.room, "name", "") or "livekit"
    await _open_session_trace(session_id)

    # None disables the 15s user-away prompt ("Still there?") during a silent measurement.
    session = AgentSession(
        llm=mazed.realtime.RealtimeModel(voice="sophie", keyterms=KEYTERMS),
        user_away_timeout=None,
    )

    @session.on("error")
    def _on_error(ev):
        logger.error("session error: %s", ev.error)

    @session.on("function_tools_executed")
    def _on_tools(ev):
        logger.info("tools executed: %s", [c.name for c in ev.function_calls])

    @session.on("close")
    def _on_close(ev):
        global _active_session
        logger.info("session closed: %s", ev.reason)
        _active_session = None
        for zone in list(_remeasure_tasks):
            cancel_remeasure(zone)
        _close_session_trace()

    global _active_session
    _active_session = session
    zone_ctx = await asyncio.to_thread(build_zone_context)
    instructions = INSTRUCTIONS
    if zone_ctx:
        instructions += "\n\nPlant context (loaded at session start):\n" + zone_ctx
        logger.info("zone context loaded (%d lines)", zone_ctx.count("\n") + 1)

    try:
        await session.start(
            agent=Agent(
                instructions=instructions,
                tools=[log_reading, get_zone_history, lookup_sop, add_operator_statement, log_intervention],
            ),
            room=ctx.room,
        )
        await session.generate_reply(
            instructions="Say one sentence only: you are Sterivox, and they can say particle count and show the counter."
        )
    except Exception:
        _close_session_trace()
        raise


if __name__ == "__main__":
    cli.run_app(server)
