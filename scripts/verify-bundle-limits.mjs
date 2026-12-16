import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_CLOUDFLARE_BYTES = 25 * 1024 * 1024;
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'apps', 'web', 'dist');

if (!fs.existsSync(distDir)) {
  console.error(`[verify:cloudflare] Missing build directory: ${distDir}`);
  process.exit(1);
}

const headersFile = path.join(distDir, '_headers');
if (!fs.existsSync(headersFile)) {
  console.error('[verify:cloudflare] Missing _headers in dist output!');
  process.exit(1);
}
const headersText = fs.readFileSync(headersFile, 'utf8');
if (
  !headersText.includes('Cross-Origin-Opener-Policy: same-origin') ||
  !headersText.includes('Cross-Origin-Embedder-Policy: credentialless')
) {
  console.error('[verify:cloudflare] _headers missing required COOP/COEP directives!');
  process.exit(1);
}
if (headersText.includes('require-corp')) {
  console.error('[verify:cloudflare] Forbidden COEP require-corp detected in _headers!');
  process.exit(1);
}

const oversized = [];
const forbiddenMatches = [];
let totalFiles = 0;
let maxFile = { file: '', size: 0 };

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else {
      totalFiles += 1;
      const rel = path.relative(distDir, full);
      const stat = fs.statSync(full);
      if (stat.size > maxFile.size) {
        maxFile = { file: rel, size: stat.size };
      }
      if (stat.size >= MAX_CLOUDFLARE_BYTES) {
        oversized.push({ file: rel, size: stat.size });
      }
      if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
        const text = fs.readFileSync(full, 'utf8');
        if (/libvips|@img\/sharp|jszip/i.test(text)) {
          forbiddenMatches.push(rel);
        }
      }
    }
  }
}

walk(distDir);

if (forbiddenMatches.length > 0) {
  console.error('[verify:cloudflare] Forbidden copyleft/Node-image artifacts found in browser bundle:', forbiddenMatches);
  process.exit(1);
}

if (oversized.length > 0) {
  console.error('[verify:cloudflare] Files exceeding Cloudflare Pages 25 MiB limit:');
  for (const o of oversized) {
    console.error(`  - ${o.file}: ${(o.size / (1024 * 1024)).toFixed(2)} MiB`);
  }
  process.exit(1);
}

console.log(
  `[verify:cloudflare] PASS: ${totalFiles} files verified (<25 MiB). Largest: ${maxFile.file} (${(
    maxFile.size / 1024
  ).toFixed(1)} KiB). COOP/COEP headers valid.`,
);
