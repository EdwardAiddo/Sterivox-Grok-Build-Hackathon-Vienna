# Sterivox agent (Percept-1 talks, sees, and logs readings)

Python 3.10+ needed. From this folder, in PowerShell:

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python agent.py dev
```

Keys are read from the repo root `.env` (git-ignored). Add `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
`LIVEKIT_API_SECRET` there, next to `MAZED_API_KEY` (LiveKit Cloud -> project -> Settings -> API keys),
plus `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Zones and limits load from Supabase when the
session starts; if that fails, the agent keeps the built-in Annex 1 tables.
Percept-1 needs a public LiveKit URL: LiveKit Cloud, not localhost.

`pytest` checks `classify()` against the Annex 1 boundaries. It does not call Supabase.

Test: open https://agents-playground.livekit.io , connect to your LiveKit Cloud project,
turn on mic + camera, wait for "Sterivox" to greet you (English only), then say
"Particle count, needle zone" and hold a photo of the particle counter (e.g. `counter_4180.png` from the setup kit) up to the camera
(on your phone). Expected: it reads 4,180 back, you confirm, `log_reading` stores an ACTION
reading. On ACTION it calls `open_deviation`, tells the operator QA is notified, and asks about
interventions in the last 10 minutes. Their answer is saved with `add_operator_statement`, which
POSTs the Grok Bot webhook (`GROKBOT_WEBHOOK_URL` and `GROKBOT_WEBHOOK_KEY`, same Bearer JSON call
as the setup check). `GROKBOT_ENABLED` defaults to on. If no statement arrives, that webhook fires
once, 90 seconds after the deviation was opened. A webhook failure does not undo the saved rows.
When the operator reports an intervention, the agent calls `log_intervention` (zone, reason, optional glove port).
Procedure questions go through `lookup_sop`, which searches `sops/` locally and cites the SOP number.
`LANGFUSE_ENABLED` defaults to on when `LANGFUSE_PUBLIC_KEY` is set: one trace per LiveKit session,
one span per tool call. A tracing failure does not fail the tool. The session does not use the
15-second user-away prompt, so a silent measurement is not interrupted.

**Memory and follow-ups.** At session start the agent loads a short plant context from Supabase (last 5
readings per Grade A zone, open deviations, interventions in the last 2 h, counter calibration) and adds it
to its instructions, so it can say "the last reading here was OK, 1,250, forty minutes ago" or "there is
already an open deviation on this zone". `get_zone_history(zone)` gives the same summary on demand.
After an ALERT reading the agent reminds the operator to repeat the count after `REMEASURE_DELAY_S`
seconds (default 300; use 30 for a demo). A new reading for that zone cancels the reminder.
`pytest` covers this in `test_remeasure.py`.
