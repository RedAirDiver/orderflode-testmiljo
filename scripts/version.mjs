// Byggnummer och commit för appen. Används av Vite vid bygget och av servern.
// Numret är antalet commits (git rev-list --count HEAD). Saknas .git, som när
// en värd bygger från en kopia utan historik, används BUILD_NUMBER och
// COMMIT_SHA från miljön. Finns inget av dem blir värdet null, aldrig undefined.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function git(args) {
  try {
    return execSync(`git ${args}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    return null;
  }
}

const envNumber = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(v) : null);

export function buildInfo(env = process.env) {
  const count = git('rev-list --count HEAD');
  return {
    build: envNumber(env.BUILD_NUMBER) ?? (count ? Number(count) : null),
    sha: (env.COMMIT_SHA || '').trim().slice(0, 7) || git('rev-parse --short HEAD'),
  };
}
