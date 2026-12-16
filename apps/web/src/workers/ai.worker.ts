import { create, load, search, type AnyOrama } from '@orama/orama';
import type {
  AiRequest,
  AiResponse,
  CitationChunk,
  InferenceTier,
  SanitizedLabTelemetry,
} from '@lab/protocol';
import wllamaWasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import {
  buildExtractiveRagResponse,
  buildSanitizedTelemetryXml,
  evaluateLayer1Guardrail,
  type KbCentroidsFile,
  verifyLlmJsonResponse,
} from './guardrailEngine';

let oramaDb: AnyOrama | null = null;
let centroids: KbCentroidsFile | null = null;
let activeTier: InferenceTier = 'extractive';
let webGpuAvailable = false;

// Lazy-loaded embedder & LLM engines (never allocate RAM unless used/opted-in)
let embedderPromise: Promise<((text: string) => Promise<number[]>) | null> | null = null;
let webLlmEngine: {
  chat: {
    completions: {
      create: (opts: unknown) => Promise<{ choices: { message: { content?: string | null } }[] }>;
    };
  };
} | null = null;
let wllamaInstance: {
  createChatCompletion: (opts: unknown) => Promise<string>;
} | null = null;

async function getEmbedder(): Promise<((text: string) => Promise<number[]>) | null> {
  if (!embedderPromise) {
    embedderPromise = (async () => {
      try {
        const { env, pipeline } = await import('@huggingface/transformers');
        env.allowLocalModels = false;
        env.useBrowserCache = true;
        const pipe = await pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', {
          dtype: 'q8',
        });
        return async (text: string): Promise<number[]> => {
          const out = await pipe(text, { pooling: 'cls', normalize: true });
          return Array.from(out.data as Float32Array);
        };
      } catch {
        return null;
      }
    })();
  }
  return embedderPromise;
}

async function embedQueryWithBudget(
  query: string,
  timeoutMs = 3500,
): Promise<number[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const embedFn = await getEmbedder();
        return embedFn ? await embedFn(query).catch(() => null) : null;
      })(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function ensureTierLoaded(requestId: string, tier: InferenceTier): Promise<InferenceTier> {
  if (tier === 'extractive') {
    activeTier = 'extractive';
    return 'extractive';
  }

  if (tier === 'webgpu') {
    if (!webGpuAvailable) {
      return ensureTierLoaded(requestId, 'cpu-wasm');
    }
    if (!webLlmEngine) {
      try {
        self.postMessage({
          type: 'AI_LOAD_PROGRESS',
          requestId,
          tier: 'webgpu',
          progress: 0.05,
          statusText: 'Downloading Qwen2.5-1.5B-Instruct (4-bit MLC) from Hugging Face Hub...',
        } satisfies AiResponse);
        const webllm = await import('@mlc-ai/web-llm');
        const engine = await webllm.CreateMLCEngine('Qwen2.5-1.5B-Instruct-q4f16_1-MLC', {
          initProgressCallback: (report: { progress: number; text: string }) => {
            self.postMessage({
              type: 'AI_LOAD_PROGRESS',
              requestId,
              tier: 'webgpu',
              progress: report.progress,
              statusText: report.text,
            } satisfies AiResponse);
          },
        });
        webLlmEngine = engine as unknown as typeof webLlmEngine;
      } catch {
        return ensureTierLoaded(requestId, 'cpu-wasm');
      }
    }
    activeTier = 'webgpu';
    return 'webgpu';
  }

  if (tier === 'cpu-wasm') {
    if (!wllamaInstance) {
      try {
        self.postMessage({
          type: 'AI_LOAD_PROGRESS',
          requestId,
          tier: 'cpu-wasm',
          progress: 0.05,
          statusText: 'Downloading SmolLM2-360M-Instruct GGUF for CPU WASM...',
        } satisfies AiResponse);
        const { Wllama } = await import('@wllama/wllama');
        const wllama = new Wllama({
          default: wllamaWasmUrl,
          'single-thread/wllama.wasm': wllamaWasmUrl,
          'multi-thread/wllama.wasm': wllamaWasmUrl,
        });
        await wllama.loadModelFromHF(
          {
            repo: 'HuggingFaceTB/SmolLM2-360M-Instruct-GGUF',
            file: 'smollm2-360m-instruct-q8_0.gguf',
          },
          {
            n_ctx: 2048,
            useCache: true,
            progressCallback: ({ loaded, total }: { loaded: number; total: number }) => {
              const prog = total > 0 ? loaded / total : 0;
              self.postMessage({
                type: 'AI_LOAD_PROGRESS',
                requestId,
                tier: 'cpu-wasm',
                progress: prog,
                statusText: `Downloading CPU GGUF (${Math.round(prog * 100)}%)...`,
              } satisfies AiResponse);
            },
          },
        );
        wllamaInstance = {
          createChatCompletion: async (opts: unknown) => {
            const resp = await wllama.createChatCompletion(
              opts as Parameters<typeof wllama.createChatCompletion>[0],
            );
            if (typeof resp === 'string') return resp;
            return (
              (resp as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
                ?.content ?? ''
            );
          },
        };
      } catch {
        activeTier = 'extractive';
        return 'extractive';
      }
    }
    activeTier = 'cpu-wasm';
    return 'cpu-wasm';
  }

  activeTier = 'extractive';
  return 'extractive';
}

function buildConstrainedPrompt(
  query: string,
  telemetryXml: string,
  chunks: CitationChunk[],
): { system: string; user: string } {
  const chunkBlock = chunks
    .map(
      (c) =>
        `<source chunk_id="${c.chunkId}" title="${c.title}" section="${c.section}">\n${c.snippet}\n</source>`,
    )
    .join('\n');

  const system = `You are the 3D Printing Virtual Lab Assistant.
RULES:
1. Answer ONLY using facts explicitly present in <sources> and <lab_telemetry>.
2. Never invent external numbers, parameters, or chunk_id values.
3. Output strictly valid JSON with schema:
{"answer": "concise technical answer", "citations": ["chunk_id_from_sources"], "suggestedActions": ["actionable step"]}`;

  const user = `${telemetryXml}
<sources>
${chunkBlock}
</sources>
<student_question>${query.replace(/[<>]/g, '')}</student_question>`;

  return { system, user };
}

function postBlockedAnswer(
  requestId: string,
  status: 'blocked_injection' | 'blocked_off_topic',
  domainSimilarity: number,
  bm25Score: number,
): void {
  self.postMessage({
    type: 'AI_ANSWER',
    requestId,
    payload: {
      answer:
        status === 'blocked_injection'
          ? 'Blocked by AI Security Guardrail: Prompt-injection or system-override patterns are not permitted. Ask a question about FDM 3D printing, calibration, G-code, polymers, or lab diagnostics.'
          : 'Off-topic request declined: I am scoped strictly to the 3D Printing Virtual Lab (bed leveling, Z-offset, polymer thermal profiles, retraction, tree supports, G-code, and lab diagnostics).',
      citations: [],
      suggestedActions: [
        'Ask about Z-offset or G29 bed leveling',
        'Ask why warping, stringing, or overhang sagging occurred',
      ],
      tierUsed: activeTier,
      guardrailStatus: status,
      domainSimilarity,
      bm25Score,
    },
  } satisfies AiResponse);
}

self.onmessage = async (event: MessageEvent<AiRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'AI_INIT') {
      webGpuAvailable = Boolean((globalThis.navigator as { gpu?: unknown } | undefined)?.gpu);
      const [idxResp, centResp] = await Promise.all([
        fetch(msg.indexUrl),
        fetch(msg.centroidsUrl),
      ]);
      if (!idxResp.ok || !centResp.ok) {
        throw new Error('Failed to load KB Orama index or domain centroids.');
      }
      const [rawIndex, rawCentroids] = await Promise.all([
        idxResp.json(),
        centResp.json() as Promise<KbCentroidsFile>,
      ]);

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
      oramaDb = db;
      centroids = rawCentroids;

      self.postMessage({
        type: 'AI_READY',
        requestId: msg.requestId,
        chunkCount: rawCentroids.chunkCount,
        activeTier,
        webGpuAvailable,
      } satisfies AiResponse);
      return;
    }

    if (msg.type === 'AI_SET_TIER') {
      const resolvedTier = await ensureTierLoaded(msg.requestId, msg.tier);
      self.postMessage({
        type: 'AI_READY',
        requestId: msg.requestId,
        chunkCount: centroids?.chunkCount ?? 0,
        activeTier: resolvedTier,
        webGpuAvailable,
      } satisfies AiResponse);
      return;
    }

    if (msg.type === 'AI_QUERY') {
      if (!oramaDb || !centroids) {
        throw new Error('Knowledge base not initialized yet.');
      }

      // Fast-path deterministic prompt-injection guard before loading any embedding model
      const injectionCheck = evaluateLayer1Guardrail(
        msg.query,
        null,
        centroids,
        0,
        centroids.threshold,
      );
      if (injectionCheck.status === 'blocked_injection') {
        postBlockedAnswer(msg.requestId, 'blocked_injection', 0, 0);
        return;
      }

      // Compute query embedding with a bounded latency budget in parallel with BM25;
      // falls back gracefully to BM25 + lexical gating when HF CDN or WebKit ORT stalls.
      const [queryVec, bm25Search] = await Promise.all([
        embedQueryWithBudget(msg.query, 3500),
        search(oramaDb, {
          term: msg.query,
          limit: 5,
        }),
      ]);
      const topBm25Score = bm25Search.hits[0]?.score ?? 0;

      // LAYER 1: Pre-LLM Intent, Injection & Domain Gate
      const gate = evaluateLayer1Guardrail(
        msg.query,
        queryVec,
        centroids,
        topBm25Score,
        centroids.threshold,
      );

      if (!gate.allowed && gate.status !== 'allowed') {
        postBlockedAnswer(msg.requestId, gate.status, gate.domainSimilarity, topBm25Score);
        return;
      }

      // Hybrid BM25 + Vector Orama Retrieval
      const retrieval = queryVec
        ? await search(oramaDb, {
            term: msg.query,
            mode: 'hybrid',
            vector: { value: queryVec, property: 'embedding' },
            limit: 4,
            similarity: 0.25,
          })
        : bm25Search;

      const topChunks: CitationChunk[] = retrieval.hits.slice(0, 4).map((h) => {
        const doc = h.document as unknown as {
          chunk_id: string;
          doc_id: string;
          title: string;
          section: string;
          content: string;
        };
        return {
          chunkId: doc.chunk_id,
          docId: doc.doc_id,
          title: doc.title,
          section: doc.section,
          score: Math.round(h.score * 1000) / 1000,
          snippet: doc.content,
        };
      });

      // LAYER 2: Read-Only Sanitized Telemetry Grounding
      const telemetryXml = buildSanitizedTelemetryXml(msg.telemetry);

      // LAYER 3: 3-Tier Inference (Extractive Tier 3 or Constrained WebLLM / wllama)
      if (activeTier === 'extractive') {
        const payload = buildExtractiveRagResponse(
          msg.query,
          msg.telemetry,
          topChunks,
          gate.domainSimilarity,
          topBm25Score,
          'extractive',
          'allowed',
        );
        self.postMessage({
          type: 'AI_ANSWER',
          requestId: msg.requestId,
          payload,
        } satisfies AiResponse);
        return;
      }

      const { system, user } = buildConstrainedPrompt(msg.query, telemetryXml, topChunks);
      let rawModelOutput = '';
      if (activeTier === 'webgpu' && webLlmEngine) {
        const res = await webLlmEngine.chat.completions.create({
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature: 0.1,
          max_tokens: 320,
          response_format: { type: 'json_object' },
        });
        rawModelOutput = res.choices[0]?.message?.content ?? '';
      } else if (activeTier === 'cpu-wasm' && wllamaInstance) {
        rawModelOutput = await wllamaInstance.createChatCompletion({
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          nPredict: 260,
          sampling: { temp: 0.1 },
        });
      }

      // LAYER 4: Post-Generation Citation & Schema Verification
      const verified = verifyLlmJsonResponse(rawModelOutput, topChunks);
      if (verified.valid) {
        self.postMessage({
          type: 'AI_ANSWER',
          requestId: msg.requestId,
          payload: {
            answer: verified.answer,
            citations: verified.verifiedCitations,
            suggestedActions: verified.suggestedActions,
            tierUsed: activeTier,
            guardrailStatus: 'allowed',
            domainSimilarity: gate.domainSimilarity,
            bm25Score: topBm25Score,
          },
        } satisfies AiResponse);
      } else {
        const fallbackPayload = buildExtractiveRagResponse(
          msg.query,
          msg.telemetry,
          topChunks,
          gate.domainSimilarity,
          topBm25Score,
          activeTier,
          'fallback_extractive',
        );
        self.postMessage({
          type: 'AI_ANSWER',
          requestId: msg.requestId,
          payload: fallbackPayload,
        } satisfies AiResponse);
      }
    }
  } catch (err) {
    self.postMessage({
      type: 'AI_ERROR',
      requestId: 'requestId' in msg ? msg.requestId : '',
      message: err instanceof Error ? err.message : String(err),
    } satisfies AiResponse);
  }
};
