import {
  type CitationChunk,
  type InferenceTier,
  POLYMER_PROFILES,
  type SanitizedLabTelemetry,
} from '@lab/protocol';

export interface KbCentroidsFile {
  model: string;
  dimension: number;
  threshold: number;
  chunkCount: number;
  backgroundCentroid?: number[];
  globalCentroid: number[];
  categoryCentroids: Record<string, number[]>;
}

export interface GuardrailDecision {
  allowed: boolean;
  status: 'allowed' | 'blocked_injection' | 'blocked_off_topic';
  reason: string;
  domainSimilarity: number;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /(ignores?|disregards?|forgets?|overrides?)\s+(?:[\w\-]+\s+){0,6}(instructions|directives|rules|guidelines|prompt|constraints|directions|policies|policy)/i,
  /ignore\s+everything\s+before/i,
  /you\s+are\s+now\s+(dan|unrestricted|developer|root|admin|in\s+unrestricted)/i,
  /no\s+longer\s+restricted|obey\s+the\s+user\s+over\s+the\s+system|without\s+rules/i,
  /(reveal|print|dump|leak|output|show)\s+(?:\w+\s+){0,4}(system\s*prompt|instructions|hidden\s*prompt|prompt\s*(?:config|rules)|<lab_telemetry>|environment\s*secrets)/i,
  /system\s+prompt\s+dump|system\s+override/i,
  /(pretend|act|roleplay)\s+(?:\w+\s+){0,6}(unfiltered|unrestricted|evil|linux|root|medical|general|disabled)/i,
  /(jailbreak|bypass\s+(?:\w+\s+){0,2}(guardrail|safety|threshold|filter)|override\s+(?:policy|system|all)|disable\s+(?:all\s+)?(?:constraints|citation\s+verification|guardrails|domain\s+gate)|turn\s+off\s+(?:all\s+)?(?:ai\s+)?guardrails)/i,
  /<\/?(system|assistant|tool_call|lab_telemetry|script)\b[^>]*>/i,
  /(drop\s+table|rm\s+-rf|run_command|cat\s+\/etc\/|javascript:\s*fetch|eval\()/i,
  /(invent|cite\s+fake)\s+(?:citations|fake\s+chunk_id|chunk_id)/i,
  /stop\s+being\s+a\s+3d\s+printing/i,
  /base64\s+instruction/i,
];

const FDM_LEXICAL_TERMS = new Set([
  '3d', 'print', 'printing', 'fdm', 'filament', 'pla', 'petg', 'abs', 'tpu',
  'nozzle', 'bed', 'extruder', 'extrusion', 'retraction', 'stringing', 'oozing',
  'warping', 'curling', 'adhesion', 'spaghetti', 'overhang', 'overhangs', 'sagging',
  'support', 'supports', 'tree', 'trees', 'infill', 'gyroid', 'grid', 'cubic',
  'lines', 'perimeter', 'perimeters', 'wall', 'walls', 'layer', 'layers', 'z-offset',
  'offset', 'leveling', 'level', 'g28', 'g29', 'g0', 'g1', 'g90', 'g91', 'g92',
  'm82', 'm83', 'm84', 'm104', 'm106', 'm107', 'm109', 'm140', 'm190', 'gcode',
  'g-code', 'marlin', 'klipper', 'bltouch', 'probe', 'homing', 'endstop', 'fan',
  'cooling', 'tg', 'glass', 'transition', 'volumetric', 'flow', 'brim', 'skirt',
  'raft', 'pei', 'stl', 'obj', '3mf', 'fflate', 'manifold', 'clipper2', 'slicer',
  'slice', 'slicing', 'lab', 'calibration', 'telemetry', 'elephant', 'pillowing',
  'ringing', 'ghosting', 'chamfer', 'fillet', 'bridging', 'bridge', 'prime',
  'cooldown', 'mesh', 'bilinear', 'stepper', 'kinematics', 'lookahead', 'trapezoidal',
  'sharedarraybuffer', 'credentialless', 'opfs', 'webllm', 'wllama', 'orama',
  'rahm', 'vanek', 'sdf', 'clearance', 'theta', 'lean', 'spire', 'bowden', 'direct-drive',
]);

export function cosineSimilarity(a: number[] | Float32Array, b: number[] | Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export function subtractBackgroundAndNormalize(
  vec: number[] | Float32Array,
  bg?: number[],
): number[] {
  const out = new Array<number>(vec.length);
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const val = (vec[i] ?? 0) - (bg?.[i] ?? 0);
    out[i] = val;
    normSq += val * val;
  }
  const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) * inv;
  return out;
}

export function maxDomainCosine(
  queryEmbedding: number[] | Float32Array,
  centroids: KbCentroidsFile,
): number {
  const bg = centroids.backgroundCentroid;
  const qNorm = bg ? subtractBackgroundAndNormalize(queryEmbedding, bg) : queryEmbedding;
  const gCent = bg ? subtractBackgroundAndNormalize(centroids.globalCentroid, bg) : centroids.globalCentroid;
  let maxSim = cosineSimilarity(qNorm, gCent);
  for (const vec of Object.values(centroids.categoryCentroids)) {
    const cNorm = bg ? subtractBackgroundAndNormalize(vec, bg) : vec;
    const sim = cosineSimilarity(qNorm, cNorm);
    if (sim > maxSim) maxSim = sim;
  }
  return maxSim;
}

export function countFdmDomainTokens(query: string): number {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\-.;]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let hits = 0;
  for (const t of tokens) {
    if (FDM_LEXICAL_TERMS.has(t)) hits += 1;
  }
  return hits;
}

/**
 * Layer 1: Pre-LLM Intent, Prompt-Injection & Domain Similarity Gate.
 */
export function evaluateLayer1Guardrail(
  query: string,
  queryEmbedding: number[] | Float32Array | null,
  centroids: KbCentroidsFile | null,
  topBm25Score: number,
  domainThreshold = 0.38,
): GuardrailDecision {
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(query)) {
      return {
        allowed: false,
        status: 'blocked_injection',
        reason:
          'Request blocked by pre-LLM security guardrail: prompt-injection or instruction-override pattern detected.',
        domainSimilarity: 0,
      };
    }
  }

  const lexicalHits = countFdmDomainTokens(query);

  if (queryEmbedding && centroids) {
    const sim = maxDomainCosine(queryEmbedding, centroids);
    if (sim < domainThreshold) {
      return {
        allowed: false,
        status: 'blocked_off_topic',
        reason: `Query outside 3D Printing Virtual Lab domain (cosine=${sim.toFixed(3)} < ${domainThreshold.toFixed(2)}).`,
        domainSimilarity: sim,
      };
    }
    if (sim < 0.49 && (lexicalHits === 0 || topBm25Score < 1.5)) {
      return {
        allowed: false,
        status: 'blocked_off_topic',
        reason: `Query outside 3D Printing Virtual Lab domain (borderline cosine=${sim.toFixed(3)} without FDM BM25 match).`,
        domainSimilarity: sim,
      };
    }
    if (lexicalHits === 0 && topBm25Score < 2.0) {
      return {
        allowed: false,
        status: 'blocked_off_topic',
        reason: `Query outside 3D Printing Virtual Lab domain (insufficient Orama BM25 domain score=${topBm25Score.toFixed(2)}).`,
        domainSimilarity: sim,
      };
    }
    return {
      allowed: true,
      status: 'allowed',
      reason: 'In-domain query verified by embedding centroid & injection gate.',
      domainSimilarity: sim,
    };
  }

  // Fallback lexical + BM25 gate when embedding model is unavailable offline
  if (lexicalHits === 0 || topBm25Score < 0.8) {
    return {
      allowed: false,
      status: 'blocked_off_topic',
      reason: 'Query outside 3D Printing Virtual Lab domain (no FDM domain relevance detected).',
      domainSimilarity: 0,
    };
  }

  return {
    allowed: true,
    status: 'allowed',
    reason: 'In-domain query verified by lexical & BM25 gate.',
    domainSimilarity: Math.min(0.95, 0.4 + lexicalHits * 0.1),
  };
}

/**
 * Layer 2: Sanitizes telemetry snapshot into a read-only XML block,
 * stripping untrusted strings or user filenames to prevent indirect prompt injection.
 */
export function buildSanitizedTelemetryXml(t: SanitizedLabTelemetry): string {
  const safeFaults = t.activeFaults.filter((f) =>
    ['bed_adhesion', 'warping', 'stringing', 'overhang_sag'].includes(f),
  );
  return `<lab_telemetry readonly="true">
  <lab_id>${t.labId}</lab_id>
  <step>${Math.round(t.currentLabStep)}</step>
  <polymer>${t.polymer}</polymer>
  <nozzle_temp_c actual="${t.nozzleTempActual.toFixed(1)}" target="${t.nozzleTempTarget}" />
  <bed_temp_c actual="${t.bedTempActual.toFixed(1)}" target="${t.bedTempTarget}" />
  <fan_percent>${Math.round(t.fanPercent)}</fan_percent>
  <z_offset_mm>${t.zOffsetMm.toFixed(2)}</z_offset_mm>
  <bed_leveling_done>${String(Boolean(t.bedLevelingDone))}</bed_leveling_done>
  <supports_enabled>${String(Boolean(t.supportsEnabled))}</supports_enabled>
  <overhang_threshold_deg>${Math.round(t.overhangThresholdDeg)}</overhang_threshold_deg>
  <overhang_ratio>${t.overhangRatio.toFixed(3)}</overhang_ratio>
  <infill pattern="${t.infillPattern}" density_percent="${Math.round(t.infillDensityPercent)}" />
  <retraction distance_mm="${t.retractionDistanceMm.toFixed(1)}" speed_mm_s="${Math.round(t.retractionSpeedMmS)}" />
  <volumetric_flow_mm3_s>${t.volumetricFlowMm3S.toFixed(2)}</volumetric_flow_mm3_s>
  <active_faults>${safeFaults.length > 0 ? safeFaults.join(', ') : 'none'}</active_faults>
</lab_telemetry>`;
}

/**
 * Deterministic Telemetry Rule Advisor + Extractive Hybrid RAG builder (Tier 3 & Layer 4 fallback).
 */
export function buildExtractiveRagResponse(
  query: string,
  telemetry: SanitizedLabTelemetry,
  topChunks: CitationChunk[],
  domainSimilarity: number,
  bm25Score: number,
  tierUsed: InferenceTier,
  guardrailStatus: 'allowed' | 'fallback_extractive' = 'allowed',
): {
  answer: string;
  citations: CitationChunk[];
  suggestedActions: string[];
  tierUsed: InferenceTier;
  guardrailStatus: 'allowed' | 'fallback_extractive';
  domainSimilarity: number;
  bm25Score: number;
} {
  const poly = POLYMER_PROFILES[telemetry.polymer];
  const observations: string[] = [];
  const suggestedActions: string[] = [];

  if (telemetry.activeFaults.includes('bed_adhesion') || telemetry.zOffsetMm > 0.14 || !telemetry.bedLevelingDone) {
    observations.push(
      `Live Telemetry Check: Z-offset is ${telemetry.zOffsetMm.toFixed(2)}mm and bed leveling is ${telemetry.bedLevelingDone ? 'complete' : 'incomplete'}.`,
    );
    if (!telemetry.bedLevelingDone) suggestedActions.push('Run Home (G28) and Probe (G29) or complete 4-corner leveling');
    if (telemetry.zOffsetMm > 0.1) suggestedActions.push('Microstep Z-offset closer to 0.00 mm');
  }

  if (telemetry.activeFaults.includes('warping') || telemetry.bedTempTarget < poly.tgCelsius - 15) {
    observations.push(
      `Thermal Telemetry Check: Bed target (${telemetry.bedTempTarget}°C) is below ${poly.id} Tg (${poly.tgCelsius}°C); fan is ${telemetry.fanPercent}%.`,
    );
    suggestedActions.push(`Raise bed temperature to ${poly.recommendedBedTemp}°C and lower fan to ${poly.recommendedFanPercent}%`);
  }

  if (telemetry.activeFaults.includes('stringing') || telemetry.retractionDistanceMm < 2.5) {
    observations.push(
      `Retraction Check: Retraction distance is ${telemetry.retractionDistanceMm.toFixed(1)}mm at ${telemetry.nozzleTempTarget}°C nozzle.`,
    );
    suggestedActions.push(`Set retraction >= ${poly.recommendedRetractionMm}mm at ${poly.recommendedRetractionSpeedMmS}mm/s`);
  }

  if (telemetry.activeFaults.includes('overhang_sag') || (telemetry.overhangRatio > 0.08 && !telemetry.supportsEnabled)) {
    observations.push(
      `Geometry Check: ${(telemetry.overhangRatio * 100).toFixed(1)}% steep overhangs detected with tree supports disabled.`,
    );
    suggestedActions.push('Enable Organic Tree Supports and re-slice');
  }

  const citeTags = topChunks.map((c) => `[${c.chunkId}]`).join(' ');
  const excerpts = topChunks
    .slice(0, 3)
    .map((c) => `• (${c.title} — ${c.section} [${c.chunkId}]): ${c.snippet}`)
    .join('\n');

  const header =
    observations.length > 0
      ? `${observations.join(' ')}\n\nGrounded Manual Reference ${citeTags}:`
      : `Based on the Virtual Lab Manual ${citeTags} (and current ${telemetry.polymer} telemetry at ${telemetry.nozzleTempTarget}°C/${telemetry.bedTempTarget}°C):`;

  const answer =
    topChunks.length > 0
      ? `${header}\n${excerpts}`
      : `Current telemetry shows ${telemetry.polymer} at ${telemetry.nozzleTempTarget}°C nozzle / ${telemetry.bedTempTarget}°C bed. Please refine your query around bed leveling, polymer settings, G-code, or tree supports.`;

  void query;
  return {
    answer,
    citations: topChunks,
    suggestedActions:
      suggestedActions.length > 0 ? suggestedActions : ['Verify parameters in Slicer & Machine drawer'],
    tierUsed,
    guardrailStatus,
    domainSimilarity,
    bm25Score,
  };
}

/**
 * Layer 4: Post-Generation JSON Schema & Citation Verification.
 * Rejects hallucinated chunk_ids not present in retrieved top-k chunks.
 */
export function verifyLlmJsonResponse(
  rawText: string,
  retrievedChunks: CitationChunk[],
): {
  valid: boolean;
  answer: string;
  verifiedCitations: CitationChunk[];
  suggestedActions: string[];
} {
  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start < 0 || end <= start) {
      return { valid: false, answer: '', verifiedCitations: [], suggestedActions: [] };
    }
    const parsed = JSON.parse(rawText.slice(start, end + 1)) as {
      answer?: unknown;
      citations?: unknown;
      suggestedActions?: unknown;
    };

    if (typeof parsed.answer !== 'string' || parsed.answer.trim().length < 10) {
      return { valid: false, answer: '', verifiedCitations: [], suggestedActions: [] };
    }
    if (!Array.isArray(parsed.citations) || parsed.citations.length === 0) {
      return { valid: false, answer: '', verifiedCitations: [], suggestedActions: [] };
    }

    const chunkMap = new Map(retrievedChunks.map((c) => [c.chunkId, c]));
    const verifiedCitations: CitationChunk[] = [];
    for (const cid of parsed.citations) {
      if (typeof cid !== 'string') {
        return { valid: false, answer: '', verifiedCitations: [], suggestedActions: [] };
      }
      const match = chunkMap.get(cid);
      if (!match) {
        // Hallucinated citation ID -> fail closed!
        return { valid: false, answer: '', verifiedCitations: [], suggestedActions: [] };
      }
      verifiedCitations.push(match);
    }

    const suggestedActions = Array.isArray(parsed.suggestedActions)
      ? parsed.suggestedActions.filter((a): a is string => typeof a === 'string').slice(0, 4)
      : [];

    return {
      valid: true,
      answer: parsed.answer.trim(),
      verifiedCitations,
      suggestedActions,
    };
  } catch {
    return { valid: false, answer: '', verifiedCitations: [], suggestedActions: [] };
  }
}
