import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crateDir = path.join(rootDir, 'crates', 'slicer-wasm');
const outDir = path.join(rootDir, 'apps', 'web', 'src', 'wasm', 'pkg');

const rustBinCandidates = [
  path.join(process.env.HOME ?? '', '.local', 'rust', 'bin'),
  path.join(process.env.HOME ?? '', '.cargo', 'bin'),
];
const env = {
  ...process.env,
  PATH: [...rustBinCandidates.filter((p) => p && fs.existsSync(p)), process.env.PATH].join(
    path.delimiter,
  ),
};
if (process.env.SSL_CERT_FILE && !env.CARGO_HTTP_CAINFO) {
  env.CARGO_HTTP_CAINFO = process.env.SSL_CERT_FILE;
}

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

fs.mkdirSync(outDir, { recursive: true });

console.log('[build-wasm] Building crates/slicer-wasm (wasm32-unknown-unknown, +simd128)...');
run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], crateDir);

const wasmBinary = path.join(
  crateDir,
  'target',
  'wasm32-unknown-unknown',
  'release',
  'slicer_wasm.wasm',
);
if (!fs.existsSync(wasmBinary)) {
  console.error(`[build-wasm] Missing compiled WASM binary: ${wasmBinary}`);
  process.exit(1);
}

console.log(`[build-wasm] Generating wasm-bindgen JS/TS bindings into ${outDir}...`);
run(
  'wasm-bindgen',
  ['--target', 'web', '--out-dir', outDir, '--out-name', 'slicer_wasm', wasmBinary],
  crateDir,
);

console.log('[build-wasm] Complete.');
