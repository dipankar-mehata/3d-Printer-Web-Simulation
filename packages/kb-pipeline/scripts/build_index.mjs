import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { create, insert, save } from '@orama/orama';
import { pipeline } from '@huggingface/transformers';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpusDir = path.join(pkgDir, 'corpus');
const outDir = path.resolve(pkgDir, '..', '..', 'apps', 'web', 'public', 'kb');

export function listCorpusMarkdownFiles(dir = corpusDir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => path.join(dir, f));
}

function parseFrontmatterAndSections(raw) {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  const meta = { doc_id: 'unknown', title: 'Untitled', category: 'general', tags: [] };
  let body = raw;
  if (fmMatch) {
    const yaml = fmMatch[1] ?? '';
    body = fmMatch[2] ?? '';
    for (const line of yaml.split(/\r?\n/)) {
      const m = line.match(/^(\w+):\s*(.+)$/);
      if (!m) continue;
      const [, key, val] = m;
      if (key === 'doc_id') meta.doc_id = val.trim();
      else if (key === 'title') meta.title = val.trim();
      else if (key === 'category') meta.category = val.trim();
      else if (key === 'tags') {
        meta.tags = val
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
      }
    }
  }

  const lines = body.split(/\r?\n/);
  const sections = [];
  let currentSection = meta.title;
  let buf = [];

  for (const line of lines) {
    const hMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (hMatch) {
      if (buf.length > 0) {
        sections.push({ section: currentSection, text: buf.join('\n').trim() });
        buf = [];
      }
      currentSection = hMatch[1].trim();
    } else {
      buf.push(line);
    }
  }
  if (buf.length > 0) {
    sections.push({ section: currentSection, text: buf.join('\n').trim() });
  }
  return { meta, sections };
}

function chunkText(text, targetWords = 38, strideWords = 18) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  if (words.length <= targetWords) return [clean];

  const chunks = [];
  for (let start = 0; start < words.length; start += strideWords) {
    const slice = words.slice(start, start + targetWords);
    if (slice.length < 12 && chunks.length > 0) break;
    chunks.push(slice.join(' '));
    if (start + targetWords >= words.length) break;
  }
  return chunks;
}

export function buildAllChunks() {
  const files = listCorpusMarkdownFiles();
  const chunks = [];
  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const { meta, sections } = parseFrontmatterAndSections(raw);
    let idx = 0;
    for (const sec of sections) {
      if (!sec.text) continue;
      const subChunks = chunkText(sec.text, 24, 10);
      for (const content of subChunks) {
        const chunkId = `${meta.doc_id}#${idx}`;
        idx += 1;
        chunks.push({
          chunk_id: chunkId,
          doc_id: meta.doc_id,
          title: meta.title,
          section: sec.section,
          category: meta.category,
          keywords: meta.tags.join(' '),
          content: `${sec.section}: ${content}`,
        });
      }
    }
  }
  return chunks;
}

function normalizeVec(vec) {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  const inv = norm > 0 ? 1 / Math.sqrt(norm) : 1;
  return Array.from(vec, (v) => Math.round(v * inv * 1e6) / 1e6);
}

function averageNormalized(vectors) {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const acc = new Float64Array(dim);
  for (const v of vectors) {
    for (let i = 0; i < dim; i++) acc[i] += v[i];
  }
  return normalizeVec(acc);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const chunks = buildAllChunks();
  console.log(`[kb-pipeline] Generated ${chunks.length} chunks from ${listCorpusMarkdownFiles().length} markdown docs.`);

  console.log('[kb-pipeline] Loading BAAI/bge-small-en-v1.5 (Xenova/bge-small-en-v1.5) embedder...');
  const extractor = await pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', {
    dtype: 'q8',
  });

  const embeddings = [];
  const batchSize = 32;
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize).map((c) => `${c.title} | ${c.content}`);
    const out = await extractor(batch, { pooling: 'cls', normalize: true });
    const dim = out.dims[1];
    for (let r = 0; r < batch.length; r++) {
      const vec = out.data.slice(r * dim, (r + 1) * dim);
      embeddings.push(normalizeVec(vec));
    }
    if ((i / batchSize) % 4 === 0) {
      console.log(`[kb-pipeline] Embedded ${Math.min(i + batchSize, chunks.length)}/${chunks.length} chunks...`);
    }
  }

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

  const byCategory = new Map();
  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i];
    const emb = embeddings[i];
    await insert(db, {
      ...ch,
      embedding: emb,
    });
    if (!byCategory.has(ch.category)) byCategory.set(ch.category, []);
    byCategory.get(ch.category).push(emb);
  }

  const serializedIndex = await save(db);
  const indexPath = path.join(outDir, 'kb-index.orama.json');
  fs.writeFileSync(indexPath, JSON.stringify(serializedIndex));

  const bgPrompts = [
    'The weather today is sunny with light clouds in the afternoon.',
    'How do people celebrate traditional holidays around the world?',
    'Write a general summary about history, literature, music, and economics.',
    'What are some healthy breakfast ideas for busy weekdays?',
    'Explain how cellular biology and marine ecosystems function.',
    'Tell me about sports rules, travel destinations, and movie recommendations.',
    'How do financial markets, tax deductions, and software algorithms operate?',
  ];
  const bgOut = await extractor(bgPrompts, { pooling: 'cls', normalize: true });
  const bgDim = bgOut.dims[1];
  const bgAcc = new Float64Array(bgDim);
  for (let r = 0; r < bgPrompts.length; r++) {
    for (let i = 0; i < bgDim; i++) bgAcc[i] += bgOut.data[r * bgDim + i];
  }
  const backgroundCentroid = Array.from(bgAcc, (v) => Math.round((v / bgPrompts.length) * 1e6) / 1e6);

  const globalCentroid = averageNormalized(embeddings);
  const categoryCentroids = {};
  for (const [cat, vecs] of byCategory.entries()) {
    categoryCentroids[cat] = averageNormalized(vecs);
  }

  const centroidsPath = path.join(outDir, 'kb-centroids.json');
  fs.writeFileSync(
    centroidsPath,
    JSON.stringify(
      {
        model: 'Xenova/bge-small-en-v1.5',
        sourceModel: 'BAAI/bge-small-en-v1.5',
        dimension: 384,
        threshold: 0.38,
        chunkCount: chunks.length,
        backgroundCentroid,
        globalCentroid,
        categoryCentroids,
      },
      null,
      2,
    ),
  );

  const idxKb = (fs.statSync(indexPath).size / 1024).toFixed(1);
  console.log(`[kb-pipeline] Wrote ${indexPath} (${idxKb} KiB) & ${centroidsPath}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[kb-pipeline] Failed:', err);
    process.exit(1);
  });
}
