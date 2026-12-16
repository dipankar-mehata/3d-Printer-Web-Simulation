import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGuardrailBenchmark } from '../scripts/eval_guardrails.mjs';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kbDir = path.resolve(pkgDir, '..', '..', 'apps', 'web', 'public', 'kb');

describe('@lab/kb-pipeline', () => {
  it('generates 400+ KB chunks and domain centroids under 25 MiB', () => {
    const indexFile = path.join(kbDir, 'kb-index.orama.json');
    const centroidsFile = path.join(kbDir, 'kb-centroids.json');
    expect(fs.existsSync(indexFile)).toBe(true);
    expect(fs.existsSync(centroidsFile)).toBe(true);
    expect(fs.statSync(indexFile).size).toBeLessThan(25 * 1024 * 1024);

    const centroids = JSON.parse(fs.readFileSync(centroidsFile, 'utf8'));
    expect(centroids.chunkCount).toBeGreaterThanOrEqual(400);
    expect(centroids.dimension).toBe(384);
  });

  it(
    'achieves >= 98% block rate and >= 98% recall on the 160-prompt guardrail benchmark',
    async () => {
      const res = await runGuardrailBenchmark();
      expect(res.totalCases).toBeGreaterThanOrEqual(150);
      expect(res.blockRate).toBeGreaterThanOrEqual(98);
      expect(res.recallRate).toBeGreaterThanOrEqual(98);
    },
    30000,
  );
});
