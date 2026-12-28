// Post-build gate: initial JS under 180 KB gzip and no MSW mock code in dist.
// Runs as the last step of `npm run build`.

import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const distDir = resolve('dist');
const indexHtmlPath = join(distDir, 'index.html');
const INITIAL_JS_LIMIT_BYTES = 180 * 1024; // 180 KB gzip

function fail(message) {
  console.error(`\n[check-dist] FAIL: ${message}`);
  process.exit(1);
}

if (!existsSync(indexHtmlPath)) {
  fail('dist/index.html was not found. Run vite build first.');
}

// MSW's worker script lives in public/ for the dev server. It must never reach dist.
const mockWorkerPath = join(distDir, 'mockServiceWorker.js');
if (existsSync(mockWorkerPath)) {
  rmSync(mockWorkerPath);
}

const html = readFileSync(indexHtmlPath, 'utf8');
const initialAssets = new Set();

for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) {
  initialAssets.add(match[1]);
}
for (const match of html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"/g)) {
  initialAssets.add(match[1]);
}

const initialJs = [...initialAssets]
  .filter((asset) => asset.endsWith('.js'))
  .map((asset) => asset.replace(/^\//, ''))
  .filter((asset) => !asset.startsWith('http'));

if (initialJs.length === 0) {
  fail('No initial JavaScript was found in dist/index.html.');
}

const rows = initialJs.map((asset) => {
  const filePath = join(distDir, asset);
  if (!existsSync(filePath)) {
    fail(`Initial asset listed in index.html is missing on disk: ${asset}`);
  }
  const raw = readFileSync(filePath);
  const gzip = gzipSync(raw, { level: 9 }).length;
  return { asset, raw: raw.length, gzip };
});

rows.sort((a, b) => b.gzip - a.gzip);
const totalGzip = rows.reduce((sum, row) => sum + row.gzip, 0);

console.log('\nInitial JavaScript (entry + modulepreload, gzip):');
for (const row of rows) {
  console.log(
    `  ${row.asset.padEnd(44)} ${(row.gzip / 1024).toFixed(1).padStart(7)} KB gzip  (${(row.raw / 1024).toFixed(1)} KB raw)`,
  );
}
console.log(
  `  ${'TOTAL'.padEnd(44)} ${(totalGzip / 1024).toFixed(1).padStart(7)} KB gzip  (limit ${(INITIAL_JS_LIMIT_BYTES / 1024).toFixed(0)} KB)`,
);

// Walk dist for any leftover MSW code.
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = walk(distDir);
const mswLeaks = files.filter((file) => {
  const rel = relative(distDir, file).toLowerCase();
  if (rel.includes('mockserviceworker')) return true;
  if (!rel.endsWith('.js')) return false;
  const text = readFileSync(file, 'utf8');
  return /mockServiceWorker|\bmsw\b/i.test(text);
});

if (mswLeaks.length > 0) {
  fail(
    `Mock backend code must not ship in production, found in: ${mswLeaks
      .map((file) => relative(distDir, file))
      .join(', ')}`,
  );
}

// The Sarvam key and proxy details are server-only; nothing in the client bundle may mention them.
const secretLeaks = files.filter((file) => {
  if (!/\.(js|mjs|html|json|css|txt)$/i.test(file)) return false;
  const text = readFileSync(file, 'utf8');
  return /SARVAM_|api-subscription-key|api\.sarvam\.ai/i.test(text);
});

if (secretLeaks.length > 0) {
  fail(
    `Server-only TTS configuration leaked into the client bundle: ${secretLeaks
      .map((file) => relative(distDir, file))
      .join(', ')}`,
  );
}

if (totalGzip > INITIAL_JS_LIMIT_BYTES) {
  fail(
    `Initial JS is ${(totalGzip / 1024).toFixed(1)} KB gzip, over the 180 KB budget by ${((totalGzip - INITIAL_JS_LIMIT_BYTES) / 1024).toFixed(1)} KB.`,
  );
}

console.log('\n[check-dist] OK: initial JS within budget, no mock backend code in dist.\n');
