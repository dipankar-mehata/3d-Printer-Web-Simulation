import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN_PACKAGES = new Set(['jszip']);
const FORBIDDEN_STRONG_COPYLEFT_RE = /(?:^|[^a-zA-Z])(AGPL|GPL|SSPL|EUPL)(?:[^a-zA-Z]|$)/i;
const FORBIDDEN_ANY_LGPL_RE = /(?:^|[^a-zA-Z])(LGPL)(?:[^a-zA-Z]|$)/i;

// Node-only image optional deps pulled in by @huggingface/transformers for Node vision pipelines.
// Browser builds resolve to transformers.web.js + onnxruntime-web and never bundle sharp/libvips.
const NODE_ONLY_IMAGE_OPTIONAL_PREFIXES = ['@img/sharp-'];
// Metadata packages pulled in strictly by license-checker-rseidelsohn itself (dev-only).
const LICENSE_TOOL_DEV_ONLY_PACKAGES = new Set(['spdx-exceptions', 'spdx-ranges']);

const ALLOWED_PERMISSIVE_TOKENS = new Set([
  'MIT',
  'MIT-0',
  '0BSD',
  'Apache-2.0',
  'Apache 2.0',
  'BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'BSL-1.0',
  'CC0-1.0',
  'Unlicense',
  'BlueOak-1.0.0',
  'MPL-2.0',
  'Unicode-3.0',
]);

function isExpressionPermissive(licenseExpr) {
  if (!licenseExpr || typeof licenseExpr !== 'string') return false;
  if (FORBIDDEN_STRONG_COPYLEFT_RE.test(licenseExpr) || FORBIDDEN_ANY_LGPL_RE.test(licenseExpr)) {
    if (!/\bOR\b/i.test(licenseExpr) || /\bAND\b/i.test(licenseExpr)) return false;
    const parts = licenseExpr.replace(/[()]/g, '').split(/\s+OR\s+/i);
    return parts.some((p) => ALLOWED_PERMISSIVE_TOKENS.has(p.trim()));
  }
  const tokens = licenseExpr
    .replace(/[()]/g, '')
    .split(/\s+(?:AND|OR|\/)\s+|\s*,\s*/i)
    .map((t) => t.trim().replace(/\*$/, ''))
    .filter(Boolean);
  return tokens.length > 0 && tokens.every((t) => ALLOWED_PERMISSIVE_TOKENS.has(t));
}

function checkWorkspaceManifests() {
  const manifests = [
    path.join(rootDir, 'package.json'),
    path.join(rootDir, 'apps', 'web', 'package.json'),
    path.join(rootDir, 'packages', 'protocol', 'package.json'),
    path.join(rootDir, 'packages', 'kb-pipeline', 'package.json'),
    path.join(rootDir, 'packages', 'tests-e2e', 'package.json'),
  ];
  for (const manifestPath of manifests) {
    const pkg = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!ALLOWED_PERMISSIVE_TOKENS.has(pkg.license)) {
      throw new Error(`Workspace package ${pkg.name} has unapproved license: ${pkg.license}`);
    }
  }
}

function checkNpmLicenses() {
  console.log('[license:check] Auditing npm dependencies...');
  checkWorkspaceManifests();

  const binPath = path.join(rootDir, 'node_modules', '.bin', 'license-checker-rseidelsohn');
  if (!fs.existsSync(binPath)) {
    console.error('[license:check] license-checker-rseidelsohn not installed. Run npm install first.');
    process.exit(1);
  }
  const stdout = execFileSync(
    binPath,
    ['--json', '--start', rootDir, '--excludePrivatePackages'],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const parsed = JSON.parse(stdout);
  const violations = [];
  const notedExceptions = [];
  let checkedCount = 0;

  for (const [pkgKey, info] of Object.entries(parsed)) {
    checkedCount += 1;
    const atIdx = pkgKey.lastIndexOf('@');
    const pkgName = atIdx > 0 ? pkgKey.slice(0, atIdx) : pkgKey;
    const license = Array.isArray(info.licenses)
      ? info.licenses.join(' AND ')
      : String(info.licenses ?? '');

    if (FORBIDDEN_PACKAGES.has(pkgName.toLowerCase())) {
      violations.push(`Forbidden package detected: ${pkgKey} (${license})`);
      continue;
    }

    if (FORBIDDEN_STRONG_COPYLEFT_RE.test(license) && !/\bOR\b/i.test(license)) {
      violations.push(`Strong copyleft license detected: ${pkgKey} -> ${license}`);
      continue;
    }

    if (NODE_ONLY_IMAGE_OPTIONAL_PREFIXES.some((prefix) => pkgName.startsWith(prefix))) {
      notedExceptions.push(`Node-only optional image dep (excluded from browser bundle): ${pkgKey} -> ${license}`);
      continue;
    }

    if (LICENSE_TOOL_DEV_ONLY_PACKAGES.has(pkgName)) {
      notedExceptions.push(`Dev-only license-checker metadata dep: ${pkgKey} -> ${license}`);
      continue;
    }

    if (!isExpressionPermissive(license)) {
      violations.push(`Unapproved license expression: ${pkgKey} -> ${license}`);
    }
  }

  console.log(`[license:check] Audited ${checkedCount} npm packages.`);
  for (const note of notedExceptions) {
    console.log(`[license:check] Note: ${note}`);
  }
  if (violations.length > 0) {
    console.error('[license:check] NPM LICENSE VIOLATIONS:');
    for (const v of violations) console.error('  -', v);
    process.exit(1);
  }
}

function checkCargoLicenses() {
  const crateDir = path.join(rootDir, 'crates', 'slicer-wasm');
  const rustBin = path.join(process.env.HOME ?? '', '.local', 'rust', 'bin');
  const env = {
    ...process.env,
    PATH: [rustBin, process.env.PATH].filter(Boolean).join(path.delimiter),
  };
  if (process.env.SSL_CERT_FILE && !env.CARGO_HTTP_CAINFO) {
    env.CARGO_HTTP_CAINFO = process.env.SSL_CERT_FILE;
  }

  console.log('[license:check] Auditing Rust crate dependencies...');
  const res = spawnSync('cargo', ['metadata', '--format-version=1'], {
    cwd: crateDir,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.status !== 0) {
    console.error('[license:check] cargo metadata failed:', res.stderr);
    process.exit(res.status ?? 1);
  }
  const metadata = JSON.parse(res.stdout);
  const violations = [];
  for (const pkg of metadata.packages ?? []) {
    const lic = pkg.license ?? '';
    if (
      (FORBIDDEN_STRONG_COPYLEFT_RE.test(lic) || FORBIDDEN_ANY_LGPL_RE.test(lic)) &&
      !/\bOR\b/i.test(lic)
    ) {
      violations.push(`Copyleft Rust crate: ${pkg.name}@${pkg.version} -> ${lic}`);
    } else if (!isExpressionPermissive(lic)) {
      violations.push(`Unapproved Rust crate license: ${pkg.name}@${pkg.version} -> ${lic}`);
    }
  }
  console.log(`[license:check] Audited ${(metadata.packages ?? []).length} Rust crates.`);
  if (violations.length > 0) {
    console.error('[license:check] CARGO LICENSE VIOLATIONS:');
    for (const v of violations) console.error('  -', v);
    process.exit(1);
  }
}

checkNpmLicenses();
checkCargoLicenses();
console.log('[license:check] PASS: 0 copyleft or unapproved license violations.');
