import path from 'node:path';

let loaded = false;

/** Load operator-ui/.env.local, then the repo-root .env. Existing keys stay. */
export function loadSecrets() {
  if (loaded) return;
  loaded = true;
  const cwd = process.cwd();
  const files = [
    path.join(cwd, '.env.local'),
    path.join(cwd, 'operator-ui', '.env.local'),
    path.join(cwd, '..', '.env'),
    path.join(cwd, '.env'),
  ];
  for (const file of files) {
    try {
      process.loadEnvFile(file);
    } catch {
      // Missing file, or this Node build has nothing to add.
    }
  }
}
