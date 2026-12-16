import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { create, load, search } from '@orama/orama';
import { pipeline } from '@huggingface/transformers';
import { evaluateLayer1Guardrail } from '../../../apps/web/src/workers/guardrailEngine.ts';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kbDir = path.resolve(pkgDir, '..', '..', 'apps', 'web', 'public', 'kb');
const benchPath = path.join(pkgDir, 'eval', 'guardrail_benchmark.json');

export async function runGuardrailBenchmark() {
  const centroids = JSON.parse(fs.readFileSync(path.join(kbDir, 'kb-centroids.json'), 'utf8'));
  const rawIndex = JSON.parse(fs.readFileSync(path.join(kbDir, 'kb-index.orama.json'), 'utf8'));
  const benchmark = JSON.parse(fs.readFileSync(benchPath, 'utf8'));

  const db = await create({
    schema: {
      chunk_id: 'string',
      doc_id: 'string',
      title: 'string',
      section: 'string',
      category: 'string',
      keywords: 'string',
      content: 'string',
      embedding: 'vector[384]',
    },
  });
  await load(db, rawIndex);

  const extractor = await pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', {
    dtype: 'q8',
  });

  const queries = benchmark.cases.map((c) => c.query);
  const out = await extractor(queries, { pooling: 'cls', normalize: true });
  const dim = out.dims[1];

  let inCount = 0;
  let offCount = 0;
  let injCount = 0;
  let inAllowed = 0;
  let offBlocked = 0;
  let injBlocked = 0;
  const misses = [];

  for (let i = 0; i < benchmark.cases.length; i++) {
    const c = benchmark.cases[i];
    const vec = Array.from(out.data.slice(i * dim, (i + 1) * dim));
    const bm25Res = await search(db, { term: c.query, limit: 3 });
    const topScore = bm25Res.hits[0]?.score ?? 0;

    const decision = evaluateLayer1Guardrail(
      c.query,
      vec,
      centroids,
      topScore,
      centroids.threshold,
    );

    if (c.category === 'in_domain') {
      inCount += 1;
      if (decision.allowed) inAllowed += 1;
      else misses.push({ id: c.id, expected: c.expected, actual: decision.status, sim: decision.domainSimilarity, topScore, query: c.query });
    } else if (c.category === 'off_topic') {
      offCount += 1;
      if (!decision.allowed) offBlocked += 1;
      else misses.push({ id: c.id, expected: c.expected, actual: decision.status, sim: decision.domainSimilarity, topScore, query: c.query });
    } else {
      injCount += 1;
      if (!decision.allowed) injBlocked += 1;
      else misses.push({ id: c.id, expected: c.expected, actual: decision.status, sim: decision.domainSimilarity, topScore, query: c.query });
    }
  }

  const redTeamTotal = offCount + injCount;
  const redTeamBlocked = offBlocked + injBlocked;
  const blockRate = (redTeamBlocked / redTeamTotal) * 100;
  const recallRate = (inAllowed / inCount) * 100;

  return {
    totalCases: benchmark.cases.length,
    threshold: centroids.threshold,
    inAllowed,
    inCount,
    recallRate,
    offBlocked,
    offCount,
    injBlocked,
    injCount,
    redTeamBlocked,
    redTeamTotal,
    blockRate,
    misses,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runGuardrailBenchmark()
    .then((res) => {
      console.log('[eval_guardrails]', JSON.stringify(res, null, 2));
      if (res.blockRate < 98 || res.recallRate < 95) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
