// Sterivox MCP server. Streamable HTTP at /mcp.
// Env comes from the repo-root .env. Never log secret values.
import express from "express";
import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";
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
      return textResult({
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
    description: "Daytona sandbox analysis of recent particle readings for a zone: baseline mean, last point vs baseline, and a text trend. Stub unless ENABLE_RUN_ANALYSIS is true.",
    inputSchema: {
      zone_id: z.string().min(1).describe("Zone id, e.g. FL-02-needle"),
      hours: z.number().positive().max(168).default(2).describe("Hours of readings to analyse (default 2)"),
    },
  }, async ({ zone_id, hours }) => {
    const windowHours = hours ?? 2;
    if (!flagOn("ENABLE_RUN_ANALYSIS")) {
      console.log("tool call → run_analysis skipped (flag off)", { zone_id, hours: windowHours });
      return textResult({
        enabled: false,
        tool: "run_analysis",
        detail: "not available",
        reason: "ENABLE_RUN_ANALYSIS is off. Daytona is not called.",
      });
    }
    try {
      console.log("tool call → run_analysis", { zone_id, hours: windowHours });
      const key = cleanSecret(process.env.DAYTONA_API_KEY);
      if (!key) throw new Error("DAYTONA_API_KEY is missing");
      const client = requireDb();
      const since = new Date(Date.now() - windowHours * 3600_000).toISOString();
      const [zoneRes, readingsRes] = await Promise.all([
        client.from("zones").select("id, grade").eq("id", zone_id).maybeSingle(),
        client.from("readings").select("um_0_5, taken_at").eq("zone_id", zone_id).gte("taken_at", since).order("taken_at", { ascending: true }).limit(500),
      ]);
      if (zoneRes.error) throw zoneRes.error;
      if (readingsRes.error) throw readingsRes.error;
      if (!zoneRes.data) return textResult({ error: `No zone ${zone_id}` }, true);
      const points = readingsRes.data ?? [];
      if (!points.length) {
        return textResult({ enabled: true, zone_id, hours: windowHours, readings: 0, detail: "not available" });
      }
      let actionLimit = null;
      if (zoneRes.data.grade) {
        const limitsRes = await client.from("limits").select("action_0_5um").eq("grade", zoneRes.data.grade).maybeSingle();
        if (limitsRes.error) throw limitsRes.error;
        actionLimit = limitsRes.data?.action_0_5um ?? null;
      }
      const series = points.map((p) => Number(p.um_0_5)).filter((n) => Number.isFinite(n));
      const analysis = await runDaytonaAnalysis(key, series, actionLimit);
      return textResult({ enabled: true, zone_id, hours: windowHours, grade: zoneRes.data.grade, readings: series.length, ...analysis });
    } catch (err) {
      console.log("tool call → run_analysis failed", safeError(err));
      return textResult({ error: safeError(err) }, true);
    }
  });

  server.registerTool("find_regulatory_refs", {
    description: "Look up 1–2 EU GMP references for a question via Olostep. Stub unless ENABLE_FIND_REGULATORY_REFS is true.",
    inputSchema: { question: z.string().min(1).describe("Regulatory question, e.g. Annex 1 particle limit for Grade A in operation") },
  }, async ({ question }) => {
    if (!flagOn("ENABLE_FIND_REGULATORY_REFS")) {
      console.log("tool call → find_regulatory_refs skipped (flag off)");
      return textResult({
        enabled: false,
        tool: "find_regulatory_refs",
        detail: "not available",
        reason: "ENABLE_FIND_REGULATORY_REFS is off. Olostep is not called.",
      });
    }
    try {
      console.log("tool call → find_regulatory_refs");
      const key = cleanSecret(process.env.OLOSTEP_API_KEY);
      if (!key) throw new Error("OLOSTEP_API_KEY is missing");
      const res = await fetch("https://api.olostep.com/v1/answers", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          task: question,
          json_format: { answer: "", source_document: "", source_url: "" },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Olostep HTTP ${res.status}`);
      const result = body.result ?? body;
      return textResult({ enabled: true, result });
    } catch (err) {
      console.log("tool call → find_regulatory_refs failed", safeError(err));
      return textResult({ error: safeError(err) }, true);
    }
  });

  return server;
}

async function runDaytonaAnalysis(apiKey, series, actionLimit) {
  const daytona = new Daytona({ apiKey });
  const sandbox = await daytona.v0.create({ language: "python" });
  const code = `
import json
values = ${JSON.stringify(series)}
limit = ${actionLimit === null || actionLimit === undefined ? "None" : JSON.stringify(Number(actionLimit))}
baseline = values[:-1] if len(values) > 1 else values
mean = (sum(baseline) / len(baseline)) if baseline else 0
last = values[-1] if values else None
ratio = (last / mean) if mean else None
chars = "▁▂▃▄▅▆▇█"
lo, hi = (min(values), max(values)) if values else (0, 1)
span = (hi - lo) or 1
trend = "".join(chars[min(7, int((v - lo) / span * 7))] for v in values)
print(json.dumps({
  "baseline_mean": round(mean, 1),
  "last": last,
  "times_baseline": round(ratio, 2) if ratio is not None else None,
  "action_limit": limit,
  "over_action_limit": (last > limit) if (last is not None and limit is not None) else None,
  "trend": trend,
}))
`.trim();
  try {
    const res = await sandbox.process.codeRun(code);
    if (res.exitCode !== 0) throw new Error(res.result || `sandbox exit ${res.exitCode}`);
    const line = String(res.result ?? "").trim().split("\n").filter(Boolean).pop();
    return JSON.parse(line);
  } finally {
    await sandbox.delete().catch(() => {});
    await daytona.close().catch(() => {});
  }
}

const app = express();
app.use(express.json({ limit: "1mb" }));
app.get("/health", (_req, res) => res.json({
  ok: true,
  readings_logged: readingLog.length,
  supabase: Boolean(db),
  run_analysis: flagOn("ENABLE_RUN_ANALYSIS"),
  find_regulatory_refs: flagOn("ENABLE_FIND_REGULATORY_REFS"),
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
  console.log(`   flags: run_analysis=${flagOn("ENABLE_RUN_ANALYSIS") ? "on" : "off"}  find_regulatory_refs=${flagOn("ENABLE_FIND_REGULATORY_REFS") ? "on" : "off"}`);
  if (missing.length) console.log(`   Supabase tools need: ${missing.join(", ")}`);
  console.log(`   Tunnel: cloudflared tunnel --url http://localhost:${port}`);
  console.log(`   Then add https://<tunnel>.trycloudflare.com/mcp as a Streamable HTTP MCP server.`);
});
