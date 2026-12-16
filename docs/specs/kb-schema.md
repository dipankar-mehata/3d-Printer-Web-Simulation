# Knowledge Base & Index Schema Specification (`packages/kb-pipeline`)

## Corpus Document Format
Markdown files under `packages/kb-pipeline/corpus/` use YAML frontmatter:
```yaml
---
doc_id: lab-01-bed-leveling
title: First Layer Calibration & Bed Leveling
category: lab_manual # lab_manual | calibration | slicing | tree_supports | gcode | polymer | troubleshooting
tags: [z-offset, g29, bed-leveling, adhesion]
---
```

## Chunk Schema (`kb-index.orama.json`)
Each chunk indexed in Orama stores:
- `chunk_id: string` — Stable deterministic ID (`${doc_id}#${chunkIndex}`).
- `doc_id: string`
- `title: string`
- `section: string`
- `category: string`
- `content: string` (~250–450 words, overlapping boundaries)
- `keywords: string[]`
- `embedding: number[]` (384-dim L2-normalized `BAAI/bge-small-en-v1.5` vector)

## Centroid Schema (`kb-centroids.json`)
- `model: "BAAI/bge-small-en-v1.5"`
- `dimension: 384`
- `threshold: number` (calibrated $T_{\text{domain}} \ge 0.38$)
- `globalCentroid: number[]` (384-dim L2-normalized mean of all chunks)
- `categoryCentroids: Record<string, number[]>` (per-category L2-normalized centroids)
