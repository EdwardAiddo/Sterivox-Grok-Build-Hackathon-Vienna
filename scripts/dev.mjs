#!/usr/bin/env node
// Sterivox one-command launcher. Each service stays in its own folder and process
// (as separate repos would in production); this only starts them side by side
// with coloured prefixes. No dependencies.
//
//   npm run dev                      start everything that is not already running
//   npm run dev -- --dry-run         show what would start, start nothing
//   npm run dev -- --only=mcp,agent  start a subset
//   npm run dev -- --no-tunnel       skip ngrok
//
// A service whose port is already in use is skipped with a message, not restarted.
// Ctrl+C stops only the processes this launcher started.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* no root .env: services report it */ }

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const NO_TUNNEL = args.includes('--no-tunnel');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

const venvPython = path.join(ROOT, 'agent', '.venv', WIN ? 'Scripts/python.exe' : 'bin/python');
const domain = (process.env.NGROK_DOMAIN || '').trim();

const SERVICES = [
  { name: 'mcp', color: 35, port: 8787, cwd: 'mcp-server', cmd: 'npm', args: ['run', 'dev'],
    ready: 'http://localhost:8787/health' },
  { name: 'tunnel', color: 33, port: 4040, cwd: '.', cmd: 'ngrok',
    args: ['http', ...(domain ? [`--domain=${domain}`] : []), '8787', '--log=stdout', '--log-format=logfmt'],
    filter: (line) => /url=|err|ERR|lvl=eror|lvl=crit/.test(line),
    map: (line) => { const m = line.match(/url=(https:\/\/\S+)/); return m ? `PUBLIC MCP URL → ${m[1]}/mcp  (paste in Grok Bot)` : line; } },
  { name: 'agent', color: 32, port: null, cwd: 'agent', cmd: venvPython, args: ['agent.py', 'dev'],
    filter: (line) => !/ DEBUG /.test(line) },
  { name: 'dashboard', color: 36, port: 5173, cwd: 'dashboard', cmd: 'npm', args: ['run', 'dev'], ready: 'http://localhost:5173' },
  { name: 'operator', color: 34, port: 5174, cwd: 'operator-ui', cmd: 'npm', args: ['run', 'dev'], ready: 'http://localhost:5174' },
  { name: 'token', color: 94, port: 8790, cwd: 'operator-ui', cmd: 'npm', args: ['run', 'token-server'] },
];

const paint = (c, s) => (process.stdout.isTTY ? `\x1b[${c}m${s}\x1b[0m` : s);
const pad = Math.max(...SERVICES.map((s) => s.name.length));
const tag = (s) => paint(s.color, `[${s.name.padEnd(pad)}]`);

function portInUse(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    sock.setTimeout(800);
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
    sock.once('error', () => resolve(false));
  });
}

function agentRunning() {
  // The agent has no port: look for a python process running agent.py dev.
  const probe = WIN
    ? spawnSync('powershell', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" | Where-Object { $_.CommandLine -match 'agent\\.py\\s+dev' } | Measure-Object | % Count"], { encoding: 'utf8' })
    : spawnSync('pgrep', ['-f', 'agent.py dev'], { encoding: 'utf8' });
  return WIN ? Number((probe.stdout || '0').trim()) > 0 : Boolean((probe.stdout || '').trim());
}

function hasCommand(cmd) {
  if (path.isAbsolute(cmd)) return existsSync(cmd);
  const r = spawnSync(WIN ? 'where' : 'which', [cmd], { encoding: 'utf8' });
  return r.status === 0;
}

const children = [];

function start(s) {
  // npm/ngrok are .cmd shims on Windows and need a shell; pass one command string then.
  const useShell = WIN && !path.isAbsolute(s.cmd);
  const child = spawn(useShell ? [s.cmd, ...s.args].join(' ') : s.cmd, useShell ? [] : s.args, {
    cwd: path.join(ROOT, s.cwd),
    shell: useShell,
    env: { ...process.env, FORCE_COLOR: '1', PYTHONIOENCODING: 'utf-8' },
  });
  children.push(child);
  const pipe = (stream) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const raw of lines) {
        if (!raw.trim()) continue;
        if (s.filter && !s.filter(raw)) continue;
        console.log(`${tag(s)} ${s.map ? s.map(raw) : raw}`);
      }
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);
  child.on('exit', (code) => console.log(`${tag(s)} exited (${code ?? 'signal'})`));
}

function stopAll() {
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    if (WIN) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGINT');
  }
}

const plan = [];
for (const s of SERVICES) {
  if (ONLY.length && !ONLY.includes(s.name)) continue;
  if (s.name === 'tunnel' && NO_TUNNEL) { plan.push([s, 'skip', '--no-tunnel']); continue; }
  if (!hasCommand(s.cmd)) {
    plan.push([s, 'skip', s.name === 'agent' ? 'agent/.venv missing: run npm run setup' : `${s.cmd} not found on PATH`]);
    continue;
  }
  const busy = s.port ? await portInUse(s.port) : agentRunning();
  if (busy) {
    plan.push([s, 'skip', s.port ? `port ${s.port} already in use (already running?)` : 'agent.py dev already running']);
    continue;
  }
  plan.push([s, 'start', `${s.cmd === venvPython ? 'agent/.venv python' : s.cmd} ${s.args.join(' ')}  (in ${s.cwd})`]);
}

console.log(paint(1, `\nSterivox launcher${DRY ? ' – dry run' : ''}\n`));
for (const [s, what, why] of plan) {
  console.log(`${tag(s)} ${what === 'start' ? paint(32, 'start') : paint(90, 'skip ')} ${why}`);
}
console.log('\nDashboard http://localhost:5173  ·  Operator http://localhost:5174  ·  MCP http://localhost:8787/health\n');

const toStart = plan.filter(([, what]) => what === 'start').map(([s]) => s);
if (DRY || toStart.length === 0) {
  if (!DRY) console.log('Nothing to start: everything is already running.');
  process.exit(0);
}

process.on('SIGINT', () => { console.log('\nStopping services started by this launcher…'); stopAll(); process.exit(0); });
process.on('SIGTERM', () => { stopAll(); process.exit(0); });
for (const s of toStart) start(s);
