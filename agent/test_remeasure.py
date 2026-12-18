"""ALERT re-measure reminder and zone context formatting. No LiveKit, no Supabase."""
import asyncio

import agent as sv


class FakeSession:
    def __init__(self):
        self.calls = []

    def generate_reply(self, instructions: str):
        self.calls.append(instructions)


def _run(coro):
    return asyncio.run(coro)


def test_reminder_fires_after_delay():
    async def go():
        fake = FakeSession()
        sv._active_session = fake
        sv.schedule_remeasure("FL-02-needle", delay=0.05)
        await asyncio.sleep(0.15)
        return fake.calls

    calls = _run(go())
    sv._active_session = None
    assert len(calls) == 1
    assert "FL-02-needle" in calls[0] and "SOP-EM-022" in calls[0]


def test_new_reading_cancels_reminder():
    async def go():
        fake = FakeSession()
        sv._active_session = fake
        sv.schedule_remeasure("FL-02-stopper", delay=0.1)
        await asyncio.sleep(0.02)
        cancelled = sv.cancel_remeasure("FL-02-stopper")
        await asyncio.sleep(0.15)
        return cancelled, fake.calls

    cancelled, calls = _run(go())
    sv._active_session = None
    assert cancelled is True
    assert calls == []


def test_rescheduling_keeps_one_reminder():
    async def go():
        fake = FakeSession()
        sv._active_session = fake
        sv.schedule_remeasure("FILL-ROOM", delay=0.05)
        sv.schedule_remeasure("FILL-ROOM", delay=0.05)
        await asyncio.sleep(0.15)
        return fake.calls

    calls = _run(go())
    sv._active_session = None
    assert len(calls) == 1


def test_delay_from_env(monkeypatch):
    monkeypatch.setenv("REMEASURE_DELAY_S", "30")
    assert sv.remeasure_delay_s() == 30
    monkeypatch.setenv("REMEASURE_DELAY_S", "oops")
    assert sv.remeasure_delay_s() == 300


def test_zone_line_mentions_open_deviation():
    line = sv.format_zone_line({
        "zone": "FL-02-needle",
        "grade": "A",
        "last_readings": [{"um_0_5": 1250, "um_5": 3, "status": "OK", "when": "40 min ago"}],
        "open_deviations": [{"id": "DEV-26-0001", "status": "open", "opened": "5 min ago"}],
        "interventions_last_2h": [],
        "calibration": None,
    })
    assert "OK 1,250" in line and "40 min ago" in line and "DEV-26-0001" in line
