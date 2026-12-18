# Sterivox MCP server

Streamable HTTP MCP for the deviation tools. `ping` and `check_reading` stay local. Deviation tools read and write Supabase with the service role key. `run_analysis` (Daytona v0 sandbox: baseline mean/std of OK readings, excursion factor, z-score, trend) and `find_regulatory_refs` (Olostep: up to 3 references with title, url, snippet) run when their API key is set, have a 40 s timeout, and return `available: false` instead of failing. Every `save_report` appends to `audit_log` as a hash chain (`hash = sha256(prev_hash + canonical JSON payload)`); `verify_audit_chain` recomputes it. `save_report` sets `status` to `draft_ready` and never writes `signed_by` or `signed_at`.

## Run

From this folder (Node 18+):

```powershell
npm install
npm run dev
```

Environment is loaded from the repo-root `.env` (`../.env`). Do not print that file.

| Variable | Role |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Required for deviation tools |
| `MCP_PORT` | Listen port, default `8787` |
| `DAYTONA_ENABLED` | `false` turns Daytona off. Default: on when `DAYTONA_API_KEY` is set (`ENABLE_RUN_ANALYSIS` still works) |
| `DAYTONA_API_KEY` | Daytona key |
| `OLOSTEP_ENABLED` | `false` turns Olostep off. Default: on when `OLOSTEP_API_KEY` is set (`ENABLE_FIND_REGULATORY_REFS` still works) |
| `OLOSTEP_API_KEY` | Olostep key |

Health check: [http://localhost:8787/health](http://localhost:8787/health)

## Tunnel

In a second terminal, from anywhere `cloudflared` is on `PATH`:

```powershell
cloudflared tunnel --url http://localhost:8787
```

Copy the `https://….trycloudflare.com` host and add this URL as a **Streamable HTTP** MCP server in Mazed or Grok Bot:

```text
https://<tunnel>.trycloudflare.com/mcp
```

Open `https://<tunnel>.trycloudflare.com/health` in a browser first. The trycloudflare host changes every time you restart the tunnel.

## Tools

- `ping(name)`
- `check_reading(grade, value)` — Annex 1 alert/action for grades A–C, in-memory log only
- `get_deviation(deviation_id)` — deviation row, its reading, zone, and limits
- `get_recent_events(zone_id, minutes=120)` — readings, interventions, HEPA log, and calibrations whose certified dates overlap the window
- `save_report(deviation_id, report_markdown, root_causes, capa, batch_decision_recommendation)` — draft only
- `run_analysis(zone_id, hours=2)` — stub until `ENABLE_RUN_ANALYSIS=true`
- `find_regulatory_refs(question)` — stub until `ENABLE_FIND_REGULATORY_REFS=true`

## MCP Inspector

With `npm run dev` already running:

```powershell
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP** and URL `http://localhost:8787/mcp`. You should see all seven tools. `run_analysis` and `find_regulatory_refs` answer `enabled: false` until the flags are on.

CLI (no UI):

```powershell
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --transport http --method tools/list
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --transport http --method tools/call --tool-name ping --tool-arg name=QA
```
