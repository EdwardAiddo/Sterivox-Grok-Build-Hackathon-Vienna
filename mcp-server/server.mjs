// Sterivox MCP server. Streamable HTTP at /mcp.
// Env comes from the repo-root .env. Never log secret values.
import express from "express";
import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { Daytona } from "@daytona/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.join(here, "..", ".env") });

const LIMITS = { A: { alert: 2000, action: 3520 }, B: { alert: 200000, action: 352000 }, C: { alert: 2000000, action: 3520000 } };
const jsonPayload = z.union([
  z.array(z.any()),
  z.record(z.any()),
  z.string().min(1),
]);
const readingLog = [];

const supabaseUrl = cleanSecret(process.env.SUPABASE_URL);
const supabaseKey = cleanSecret(process.env.SUPABASE_SERVICE_ROLE_KEY);
const db = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

function cleanSecret(raw) {
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

function flagOn(name) {
  const v = (process.env[name] ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

// A feature runs when its flag is true, or when no flag is set and its API key is present.
// Set the flag to false to switch it off.
function featureOn(flags, keyName) {
  for (const name of flags) {
    if ((process.env[name] ?? "").trim() !== "") return flagOn(name);
  }
  return Boolean(cleanSecret(process.env[keyName]));
}
const analysisOn = () => featureOn(["DAYTONA_ENABLED", "ENABLE_RUN_ANALYSIS"], "DAYTONA_API_KEY");
const refsOn = () => featureOn(["OLOSTEP_ENABLED", "ENABLE_FIND_REGULATORY_REFS"], "OLOSTEP_API_KEY");
const EXTERNAL_TIMEOUT_MS = 40_000;

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function notAvailable(tool, reason) {
  return textResult({ tool, available: false, detail: "not available", reason });
}

// --- Audit hash chain: hash = sha256(prev_hash + canonical JSON of payload).
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
const GENESIS = "GENESIS";
const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const chainHash = (prevHash, payload) => sha256(`${prevHash ?? GENESIS}${canonical(payload)}`);

async function appendAudit(client, eventType, payload) {
  const last = await client.from("audit_log").select("hash").order("id", { ascending: false }).limit(1).maybeSingle();
  if (last.error) throw last.error;
  const prevHash = last.data?.hash ?? GENESIS;
  const hash = chainHash(prevHash, payload);
  const ins = await client.from("audit_log").insert({ event_type: eventType, payload, prev_hash: prevHash, hash }).select("id, hash").single();
  if (ins.error) throw ins.error;
  return ins.data;
}

async function verifyChain(client) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await client.from("audit_log").select("id, event_type, payload, prev_hash, hash").order("id", { ascending: true }).range(from, from + 999);
    if (page.error) throw page.error;
    rows.push(...(page.data ?? []));
    if ((page.data ?? []).length < 1000) break;
  }
  let prev = GENESIS;
  for (const row of rows) {
    if ((row.prev_hash ?? GENESIS) !== prev) return { valid: false, entries: rows.length, broken_at_id: row.id, reason: "prev_hash does not match the previous entry" };
    if (chainHash(prev, row.payload) !== row.hash) return { valid: false, entries: rows.length, broken_at_id: row.id, reason: "hash does not match payload (entry was altered)" };
    prev = row.hash;
  }
  return { valid: true, entries: rows.length, head_hash: rows.length ? prev : null };
}

function safeError(err) {
  const msg = err instanceof Error ? err.message : String(err ?? "unknown error");
  return msg
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(api[_-]?key|token|secret|authorization)\s*[=:]\s*\S+/gi, "$1=[redacted]");
}

function textResult(payload, isError = false) {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return { isError, content: [{ type: "text", text }] };
}

function requireDb() {
  if (!db) {
    const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((n) => !cleanSecret(process.env[n]));
    throw new Error(`Supabase is not configured. Missing: ${missing.join(", ") || "SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY"}`);
  }
  return db;
}

function buildServer() {
  const server = new McpServer({ name: "sterivox", version: "0.1.0" });

  server.registerTool("ping", {
    description: "Connectivity test. Returns pong.",
    inputSchema: { name: z.string().describe("Any name") },
  }, async ({ name }) => ({ content: [{ type: "text", text: `pong, ${name}. Sterivox MCP server is reachable.` }] }));

  server.registerTool("check_reading", {
    description: "Checks a particle reading (>=0.5 um per m3) against EU GMP Annex 1 limits for a cleanroom grade and logs it.",
    inputSchema: { grade: z.enum(["A", "B", "C"]), value: z.number().describe("particles >= 0.5 um per m3") },
  }, async ({ grade, value }) => {
    const l = LIMITS[grade];
    const status = value > l.action ? "ACTION" : value > l.alert ? "ALERT" : "OK";
    readingLog.push({ at: new Date().toISOString(), grade, value, status });
    console.log("tool call → check_reading", { grade, value, status });
    return { content: [{ type: "text", text: `Grade ${grade}: ${value} per m3 → ${status} (alert ${l.alert}, action ${l.action}). Logged as reading #${readingLog.length}.` }] };
  });

  server.registerTool("get_deviation", {
    description: "Load one deviation with its particle reading, zone, and Annex 1 / alert limits.",
    inputSchema: { deviation_id: z.string().min(1).describe("Deviation id, e.g. DEV-26-0142") },
  }, async ({ deviation_id }) => {
    try {
      console.log("tool call → get_deviation", { deviation_id });
      const client = requireDb();
      const deviation = await client.from("deviations").select("*").eq("id", deviation_id).maybeSingle();
      if (deviation.error) throw deviation.error;
      if (!deviation.data) return textResult({ error: `No deviation ${deviation_id}` }, true);

      const [reading, zone] = await Promise.all([
        deviation.data.reading_id
          ? client.from("readings").select("id, zone_id, um_0_5, um_5, status, operator_id, source, taken_at").eq("id", deviation.data.reading_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        client.from("zones").select("id, name, grade, room").eq("id", deviation.data.zone_id).maybeSingle(),
      ]);
      if (reading.error) throw reading.error;
      if (zone.error) throw zone.error;

      let limits = null;
      if (zone.data?.grade) {
        const limitsRes = await client.from("limits").select("grade, alert_0_5um, action_0_5um, action_5um").eq("grade", zone.data.grade).maybeSingle();
        if (limitsRes.error) throw limitsRes.error;
        limits = limitsRes.data;
      }

      return textResult({
        deviation: deviation.data,
        reading: reading.data,
        zone: zone.data,
        limits,
      });
    } catch (err) {
      console.log("tool call → get_deviation failed", safeError(err));
      return textResult({ error: safeError(err) }, true);
    }
  });

  server.registerTool("get_recent_events", {
    description: "Compact recent events for one zone: particle readings, interventions, HEPA differential pressure, and calibrations whose certified interval overlaps the window.",
    inputSchema: {
      zone_id: z.string().min(1).describe("Zone id, e.g. FL-02-needle"),
      minutes: z.number().int().positive().max(10080).default(120).describe("Lookback window in minutes (default 120)"),
    },
  }, async ({ zone_id, minutes }) => {
    try {
      const windowMinutes = minutes ?? 120;
      console.log("tool call → get_recent_events", { zone_id, minutes: windowMinutes });
      const client = requireDb();
      const since = new Date(Date.now() - windowMinutes * 60_000);
      const sinceIso = since.toISOString();
      const sinceDate = sinceIso.slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);

      const [readings, interventions, hepa, calibrations] = await Promise.all([
        client.from("readings")
          .select("id, um_0_5, um_5, status, operator_id, source, taken_at")
          .eq("zone_id", zone_id)
          .gte("taken_at", sinceIso)
          .order("taken_at", { ascending: true })
          .limit(500),
        client.from("interventions")
          .select("id, kind, glove_port, operator_id, happened_at")
          .eq("zone_id", zone_id)
          .gte("happened_at", sinceIso)
          .order("happened_at", { ascending: true })
          .limit(200),
        client.from("hepa_log")
          .select("id, diff_pressure_pa, logged_at")
          .eq("zone_id", zone_id)
          .gte("logged_at", sinceIso)
          .order("logged_at", { ascending: true })
          .limit(500),
        client.from("calibrations")
          .select("instrument_id, calibrated_on, next_due, result")
          .eq("zone_id", zone_id)
          .lte("calibrated_on", today)
          .gte("next_due", sinceDate),
      ]);
      for (const res of [readings, interventions, hepa, calibrations]) {
        if (res.error) throw res.error;
      }

      return textResult({
        zone_id,
        minutes: windowMinutes,
        since: sinceIso,
        readings: readings.data ?? [],
        interventions: interventions.data ?? [],
        hepa_log: hepa.data ?? [],
        calibrations: calibrations.data ?? [],
      });
    } catch (err) {
      console.log("tool call → get_recent_events failed", safeError(err));
      return textResult({ error: safeError(err) }, true);
    }
  });

  server.registerTool("save_report", {
    description: "Save a DRAFT deviation report and set status to draft_ready. Does not sign: signed_by and signed_at are never written. A human must sign.",
    inputSchema: {
      deviation_id: z.string().min(1),
      report_markdown: z.string().min(1).describe("Draft report markdown"),
      root_causes: jsonPayload.describe("JSON list or object of root-cause hypotheses"),
      capa: jsonPayload.describe("JSON list or object of corrective and preventive actions"),
      batch_decision_recommendation: z.string().min(1).describe("Recommendation text only. QA decides; this does not approve a batch."),
    },
  }, async ({ deviation_id, report_markdown, root_causes, capa, batch_decision_recommendation }) => {
    try {
      console.log("tool call → save_report", { deviation_id, status: "draft_ready" });
      const client = requireDb();
      // Allowlist only. signed_by and signed_at must stay untouched so a human signs.
      const patch = {
        report_markdown,
        root_causes,
        capa,
        batch_decision: batch_decision_recommendation,
        status: "draft_ready",
      };
      const updated = await client
        .from("deviations")
        .update(patch)
        .eq("id", deviation_id)
        .select("id, status, report_markdown, root_causes, capa, batch_decision, signed_by, signed_at")
        .maybeSingle();
      if (updated.error) throw updated.error;
      if (!updated.data) return textResult({ error: `No deviation ${deviation_id}` }, true);
      let audit = null;
      try {
        audit = await appendAudit(client, "report_saved", {
          deviation_id,
          status: "draft_ready",
          report_sha256: sha256(report_markdown),
          batch_decision: batch_decision_recommendation,
          at: new Date().toISOString(),
        });
      } catch (auditErr) {
        console.log("audit append failed", safeError(auditErr));
      }
      return textResult({
        audit_entry: audit ? { id: audit.id, hash: audit.hash } : "not recorded",
        id: updated.data.id,
        status: updated.data.status,
        batch_decision: updated.data.batch_decision,
        signed_by: updated.data.signed_by,
        signed_at: updated.data.signed_at,
        saved: true,
      });
    } catch (err) {
      console.log("tool call → save_report failed", safeError(err));
      return textResult({ error: safeError(err) }, true);
    }
  });

  server.registerTool("run_analysis", {
    description: "Daytona sandbox statistics for a zone's recent readings (>=0.5 um): baseline mean and std of the OK readings, last reading, excursion factor (last / baseline mean), z-score, sparkline trend. Returns available:false if Daytona is off or fails.",
    inputSchema: {
      zone_id: z.string().min(1).describe("Zone id, e.g. FL-02-needle"),
      hours: z.number().positive().max(168).default(2).describe("Hours of readings to analyse (default 2)"),
    },
  }, async ({ zone_id, hours }) => {
    const windowHours = hours ?? 2;
    if (!analysisOn()) {
      console.log("tool call → run_analysis skipped (off)", { zone_id, hours: windowHours });
      return notAvailable("run_analysis", "Daytona analysis is switched off (DAYTONA_ENABLED=false or no DAYTONA_API_KEY).");
    }
    try {
      console.log("tool call → run_analysis", { zone_id, hours: windowHours });
      const client = requireDb();
      const since = new Date(Date.now() - windowHours * 3600_000).toISOString();
      const [zoneRes, readingsRes] = await Promise.all([
        client.from("zones").select("id, grade").eq("id", zone_id).maybeSingle(),
        client.from("readings").select("um_0_5, status, taken_at").eq("zone_id", zone_id).gte("taken_at", since).order("taken_at", { ascending: true }).limit(500),
      ]);
      if (zoneRes.error) throw zoneRes.error;
      if (readingsRes.error) throw readingsRes.error;
      if (!zoneRes.data) return textResult({ error: `No zone ${zone_id}` }, true);
      const points = (readingsRes.data ?? [])
        .map((p) => ({ v: Number(p.um_0_5), s: p.status }))
        .filter((p) => Number.isFinite(p.v));
      if (!points.length) return notAvailable("run_analysis", `No readings for ${zone_id} in the last ${windowHours} h.`);
      let limits = null;
      if (zoneRes.data.grade) {
        const limitsRes = await client.from("limits").select("alert_0_5um, action_0_5um").eq("grade", zoneRes.data.grade).maybeSingle();
        if (limitsRes.error) throw limitsRes.error;
        limits = limitsRes.data;
      }
      const analysis = await withTimeout(
        runDaytonaAnalysis(cleanSecret(process.env.DAYTONA_API_KEY), points, limits),
        EXTERNAL_TIMEOUT_MS, "Daytona",
      );
      return textResult({ available: true, computed_in: "Daytona sandbox", zone_id, hours: windowHours, grade: zoneRes.data.grade, ...analysis });
    } catch (err) {
      console.log("tool call → run_analysis failed", safeError(err));
      return notAvailable("run_analysis", safeError(err));
    }
  });

  server.registerTool("find_regulatory_refs", {
    description: "Search official EU GMP / Annex 1 references for a question via Olostep. Returns up to 3 references (title, url, snippet). Returns available:false if Olostep is off or fails.",
    inputSchema: { question: z.string().min(1).describe("Regulatory question, e.g. Annex 1 Grade A particle monitoring during interventions") },
  }, async ({ question }) => {
    if (!refsOn()) {
      console.log("tool call → find_regulatory_refs skipped (off)");
      return notAvailable("find_regulatory_refs", "Olostep lookup is switched off (OLOSTEP_ENABLED=false or no OLOSTEP_API_KEY).");
    }
    try {
      console.log("tool call → find_regulatory_refs");
      const key = cleanSecret(process.env.OLOSTEP_API_KEY);
      const ctrl = new AbortController();
      const res = await withTimeout(fetch("https://api.olostep.com/v1/answers", {
        method: "POST",
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          task: `${question}\nGive up to 3 official references (EudraLex Volume 4 / EU GMP Annex 1 2022, PIC/S, EMA). Prefer health.ec.europa.eu, ema.europa.eu, picscheme.org.`,
          json_format: { references: [{ title: "", url: "", snippet: "" }] },
        }),
      }), EXTERNAL_TIMEOUT_MS, "Olostep").catch((e) => { ctrl.abort(); throw e; });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Olostep HTTP ${res.status}`);
      let parsed = body.result?.json_content ?? {};
      if (typeof parsed === "string") parsed = JSON.parse(parsed || "{}");
      const references = (parsed.references ?? [])
        .filter((r) => r && r.url)
        .slice(0, 3)
        .map((r) => ({ title: String(r.title ?? ""), url: String(r.url), snippet: String(r.snippet ?? "").slice(0, 400) }));
      if (!references.length) return notAvailable("find_regulatory_refs", "Olostep returned no references.");
      return textResult({ available: true, source: "Olostep", references, searched_sources: (body.result?.sources ?? []).slice(0, 5) });
    } catch (err) {
      console.log("tool call → find_regulatory_refs failed", safeError(err));
      return notAvailable("find_regulatory_refs", safeError(err));
    }
  });

  server.registerTool("verify_audit_chain", {
    description: "Recompute the audit_log hash chain (sha256 of prev_hash + canonical JSON payload) and report whether any entry was altered.",
    inputSchema: {},
  }, async () => {
    try {
      console.log("tool call → verify_audit_chain");
      return textResult(await verifyChain(requireDb()));
    } catch (err) {
      console.log("tool call → verify_audit_chain failed", safeError(err));
      return textResult({ error: safeError(err) }, true);
    }
  });

  return server;
}

async function runDaytonaAnalysis(apiKey, points, limits) {
  const daytona = new Daytona({ apiKey });
  let sandbox;
  const code = `
import json, statistics
pts = ${JSON.stringify(points)}
limits = json.loads(${JSON.stringify(JSON.stringify(limits ?? {}))})
values = [p["v"] for p in pts]
last = values[-1]
ok = [p["v"] for p in pts[:-1] if p["s"] == "OK"]
basis = "OK readings before the last one"
if not ok:
    ok = values[:-1]
    basis = "all readings before the last one (no OK readings in window)"
mean = statistics.mean(ok) if ok else None
std = statistics.pstdev(ok) if len(ok) > 1 else 0.0 if ok else None
factor = round(last / mean, 2) if mean else None
z = round((last - mean) / std, 1) if (mean is not None and std) else None
chars = "\u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588"
lo, hi = min(values), max(values)
span = (hi - lo) or 1
action = limits.get("action_0_5um")
print(json.dumps({
  "readings": len(values),
  "baseline_basis": basis,
  "baseline_n": len(ok),
  "baseline_mean": round(mean, 1) if mean is not None else None,
  "baseline_std": round(std, 1) if std is not None else None,
  "last": last,
  "excursion_factor": factor,
  "z_score": z,
  "action_limit": action,
  "pct_over_action": round((last - action) / action * 100, 1) if action else None,
  "trend": "".join(chars[min(7, int((v - lo) / span * 7))] for v in values),
}))
`.trim();
  try {
    sandbox = await daytona.v0.create({ language: "python" });
    const res = await sandbox.process.codeRun(code);
    if (res.exitCode !== 0) throw new Error(res.result || `sandbox exit ${res.exitCode}`);
    const line = String(res.result ?? "").trim().split("\n").filter(Boolean).pop();
    return JSON.parse(line);
  } finally {
    if (sandbox) await sandbox.delete().catch(() => {});
    await daytona.close().catch(() => {});
  }
}

const app = express();
app.use(express.json({ limit: "1mb" }));
app.get("/health", (_req, res) => res.json({
  ok: true,
  readings_logged: readingLog.length,
  supabase: Boolean(db),
  run_analysis: analysisOn(),
  find_regulatory_refs: refsOn(),
}));

app.post("/mcp", async (req, res) => {
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.log("mcp request failed", safeError(err));
    if (!res.headersSent) res.status(500).json({ error: "mcp request failed" });
  }
});

const port = Number(process.env.MCP_PORT || 8787);
app.listen(port, () => {
  const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((n) => !cleanSecret(process.env[n]));
  console.log(`MCP server on http://localhost:${port}/mcp  (health: /health)`);
  console.log(`   flags: run_analysis=${analysisOn() ? "on" : "off"}  find_regulatory_refs=${refsOn() ? "on" : "off"}`);
  if (missing.length) console.log(`   Supabase tools need: ${missing.join(", ")}`);
  console.log(`   Tunnel: cloudflared tunnel --url http://localhost:${port}`);
  console.log(`   Then add https://<tunnel>.trycloudflare.com/mcp as a Streamable HTTP MCP server.`);
});
