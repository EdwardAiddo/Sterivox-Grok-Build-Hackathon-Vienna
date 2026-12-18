#!/usr/bin/env node
// One-time setup: install each service's dependencies in its own folder.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';

function run(label, cmd, args, cwd) {
  console.log(`\n== ${label}: ${cmd} ${args.join(' ')}  (in ${path.relative(ROOT, cwd) || '.'})`);
  const shell = WIN && !path.isAbsolute(cmd);
  const r = shell
    ? spawnSync([cmd, ...args].join(' '), { cwd, stdio: 'inherit', shell: true })
    : spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`!! ${label} failed (exit ${r.status}). Fix it and run npm run setup again.`);
    process.exit(r.status || 1);
  }
}

for (const dir of ['mcp-server', 'dashboard', 'operator-ui']) {
  run(dir, 'npm', ['install'], path.join(ROOT, dir));
}

const agentDir = path.join(ROOT, 'agent');
const py = path.join(agentDir, '.venv', WIN ? 'Scripts/python.exe' : 'bin/python');
if (!existsSync(py)) run('agent venv', WIN ? 'py' : 'python3', ['-m', 'venv', '.venv'], agentDir);
run('agent deps', py, ['-m', 'pip', 'install', '-r', 'requirements.txt'], agentDir);

console.log('\nSetup done. Put your keys in the repo-root .env, then: npm run preflight && npm run dev');
