# Sterivox

**A hands-free cleanroom assistant that turns a particle excursion into a QA-ready deviation draft in under a minute.**

> **Code decides, Grok writes, a human signs.**

Built at the Grok Build Hackathon, Vienna (18 Dec 2026).

## The problem

In a sterile fill line (EU GMP Annex 1), a particle count above the action limit means a deviation. Today the operator, wearing gloves inside a Grade A/B cleanroom, writes the reading on paper. QA hears about it hours later and spends a day collecting readings, interventions, HEPA logs and calibration records before writing the investigation. Facts get lost, and the batch waits.

## What Sterivox does

1. **The operator talks to it.** They say *"particle count, needle zone"* and hold the particle counter up to the camera. The voice + vision agent (Mazed Percept-1 on LiveKit) reads the display and repeats the numbers back to confirm.
2. **Code decides.** `classify()` compares the reading with the Annex 1 limits stored in Supabase. The LLM never decides pass or fail. For an **ACTION** result the agent opens a deviation and asks: *"Was there any intervention in the last 10 minutes?"* The answer is saved word for word.
3. **Grok writes.** A webhook wakes **Grok Bot**, which investigates through the Sterivox **MCP server**. It loads the deviation, the recent events and the calibration status. It runs statistics in a **Daytona** sandbox and finds Annex 1 references with **Olostep**. Then it saves a DRAFT report with root-cause hypotheses and CAPA.
4. **A human signs.** The QA dashboard shows the room map turning red, the live event feed and the draft report. Only a named QA reviewer can approve it. Every saved report is appended to a SHA-256 hash-chained audit log, so tampering can be detected.

From reading to draft takes about 50 seconds in our end-to-end test.

## Architecture

```mermaid
flowchart LR
  OP["Operator tablet<br/>mic + camera"] -->|voice + video| LK["LiveKit Cloud<br/>Percept-1 agent<br/>(agent/)"]
  LK -->|log_reading<br/>code classifies| DB[("Supabase<br/>readings, deviations,<br/>events, audit_log")]
  LK -->|ACTION + statement<br/>webhook| GB["Grok Bot<br/>deviation skill"]
  GB -->|MCP over HTTPS| MCP["Sterivox MCP server<br/>(mcp-server/)"]
  MCP --> DB
  MCP -->|run_analysis| DT["Daytona sandbox"]
  MCP -->|find_regulatory_refs| OL["Olostep"]
  DB -->|realtime| DASH["QA dashboard<br/>(dashboard/)<br/>review + sign-off"]
```

| Part | Folder | What it is |
| --- | --- | --- |
| Voice + camera agent | `agent/` | Python, LiveKit Agents + `livekit-plugins-mazed` (Percept-1). Tools: `log_reading`, `add_operator_statement`, `log_intervention`, `lookup_sop` (answers from the local SOPs in `agent/sops/`). |
| MCP server | `mcp-server/` | Node, streamable HTTP. Tools: `get_deviation`, `get_recent_events`, `run_analysis`, `find_regulatory_refs`, `save_report`, `verify_audit_chain`. |
| Grok Bot skill | `grokbot/` | The investigation playbook Grok Bot follows (steps, report format, guardrails). |
| QA dashboard | `dashboard/` | React + Vite + Supabase realtime: room map, event feed, trend, deviation report, QA sign-off. |
| Operator UI | `operator-ui/` | Tablet front end for the operator (LiveKit room with mic + camera). |
| Scripts | `scripts/` | `preflight.py`, `e2e_backend.py`, `reset_demo.py`. |

## Sponsor tech

- **Mazed Percept-1**: real-time voice + vision model; it reads the particle counter display from the camera.
- **Grok / Grok Bot**: the investigator. A webhook triggers it, it calls our MCP tools, and it writes the draft.
- **Supabase**: Postgres for readings, limits, deviations, events and the audit chain, plus realtime for the dashboard.
- **Daytona**: an isolated sandbox for the excursion statistics (baseline mean/std, excursion factor, z-score, trend).
- **Olostep**: web answers with sources, used for EU GMP Annex 1 references.
- **Langfuse**: one trace per LiveKit session with a span for every agent tool call, so each excursion is traceable end to end.
- **Cursor**: parallel coding agents built the dashboard, operator UI and agent tuning.
- **LiveKit Cloud**: real-time media transport for the agent.

## Guardrails (GMP)

- **The status comes from code.** `classify()` (with pytest on the Annex 1 boundaries) sets OK / ALERT / ACTION. The model only repeats it.
- **Grok cannot sign.** `save_report` writes an allowlist of fields and never `signed_by` / `signed_at`. Every report starts with *"DRAFT – requires QA review and signature"*.
- **Graceful degradation.** Daytona and Olostep have a 40 s timeout and return `available: false`, so the report still gets written and says what was missing.
- **Audit trail.** `audit_log.hash = sha256(prev_hash + canonical JSON payload)`, checked with `verify_audit_chain`.
- **Secrets** live only in the git-ignored repo-root `.env`. Logs redact keys.

## Run everything (one command)

Each service keeps its own folder, dependencies and process, as separate repos would in production. The root launcher only starts them side by side with coloured prefixes:

```powershell
npm run setup        # once: npm install in mcp-server, dashboard, operator-ui + agent venv and pip install
npm run preflight    # env, Supabase, MCP, dashboard, LiveKit (read-only, 5 s)
npm run dev          # mcp (8787) + ngrok tunnel + agent + dashboard (5173) + operator UI (5174) + QA token server (8790)
```

- A service whose port is already in use is skipped with a message, so `npm run dev` is safe to run again.
- `npm run dev -- --dry-run` shows the plan; `--only=mcp,agent` starts a subset; `--no-tunnel` skips ngrok.
- Set `NGROK_DOMAIN` in `.env` to keep a static ngrok URL; the launcher prints the public MCP URL to paste into Grok Bot.
- Ctrl+C stops only what the launcher started.
- `npm run reset-demo` clears today's test data and seeds an OK baseline; `npm run e2e` runs the voice-free end-to-end test.
- The QA video call needs the `call_rooms` table: run `supabase/call_rooms.sql` once in the Supabase SQL editor.

## Run it

All parts read the repo-root `.env` (git-ignored): `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `MAZED_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GROKBOT_WEBHOOK_URL`, `GROKBOT_WEBHOOK_KEY`, `DAYTONA_API_KEY`, `OLOSTEP_API_KEY`. The dashboard uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

```powershell
# 1. MCP server (port 8787) + a public tunnel for Grok Bot
cd mcp-server; npm install; npm run dev
ngrok http 8787          # add https://<id>.ngrok-free.app/mcp to Grok Bot as a Streamable HTTP MCP server

# 2. Voice agent
cd agent; py -m venv .venv; .venv\Scripts\Activate.ps1; pip install -r requirements.txt; python agent.py dev

# 3. QA dashboard (port 5173)
cd dashboard; npm install; npm run dev

# 4. Operator tablet UI (port 5174, reads LiveKit keys from the root .env)
cd operator-ui; npm install; npm run dev
```

Grok Bot: paste `grokbot/skill_deviation_investigation.md` as the skill, connect the MCP URL above, and set the webhook URL and key in `.env`.

### Checks

```powershell
agent\.venv\Scripts\python.exe scripts\preflight.py       # env, Supabase, MCP, dashboard, LiveKit (5 s, read-only)
agent\.venv\Scripts\python.exe scripts\e2e_backend.py     # reading -> deviation -> Grok Bot draft -> MCP, no voice
agent\.venv\Scripts\python.exe scripts\reset_demo.py      # dry run; add --yes to clear today's test data and seed an OK baseline
cd agent; pytest                                         # Annex 1 limit boundaries
```

## Demo flow (3 minutes)

1. The dashboard is on screen. All rooms are green, with an OK baseline in the trend.
2. The operator on the tablet says *"Particle count, needle zone"* and shows the counter (4,180 particles/m³ ≥0.5 µm). The agent reads it back and the operator confirms.
3. The code returns ACTION (Grade A action limit 3,520). The needle zone turns red, and deviation `DEV-26-xxxx` opens.
4. The agent asks about interventions. The operator answers: *"Stopper jam on FL-02 about five minutes ago, glove port 3."*
5. About 50 s later the draft appears: summary, event table, Daytona statistics, ranked root causes, CAPA and Annex 1 references.
6. QA reads it and signs with their name. The status changes to approved, and the audit chain still verifies.

## License

MIT, see [LICENSE](LICENSE).

- `livekit-plugins-mazed` (Mazed Percept-1) is a private-beta third-party dependency under its own terms; it is not covered by this license.
- The SOPs, zones, readings and deviations in this repo are fictional demo data.
- Sterivox is a hackathon prototype, not a validated GMP system: do not use it for real batch release decisions.
