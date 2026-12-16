# ADR-004: Client-Side Hybrid RAG, 3-Tier Inference Ladder, and 4-Layer AI Guardrails

- **Status:** Accepted
- **Date:** 2026-12-16
- **Deciders:** Client-Side AI & Curriculum Engineering

## Context

Students using the Virtual Lab need context-aware troubleshooting grounded in polymer datasheets, Marlin/Klipper G-code references, and live simulator telemetry—without incurring server-side LLM API costs (`$0/month` ceiling) and without allowing off-topic misuse, prompt injection, or fabricated technical claims.

## Decision

1. **Zero-Server Hybrid RAG:**
   - Author an offline curated Markdown corpus (`packages/kb-pipeline/corpus/`) compiled into `apps/web/public/kb/kb-index.orama.json` (Orama hybrid BM25 + vector index) and `kb-centroids.json` using `BAAI/bge-small-en-v1.5` embeddings (`@huggingface/transformers`).
2. **3-Tier Inference Ladder (`ai.worker.ts`):**
   - **Tier 1 (WebGPU):** `@mlc-ai/web-llm` running quantized `Qwen2.5-1.5B-Instruct` 4-bit MLC (lazy-loaded on user opt-in and cached via OPFS/Cache API with SHA-256 verification).
   - **Tier 2 (CPU WASM):** `wllama` running `Qwen2.5-0.5B-Instruct` or `SmolLM2-360M` GGUF for devices without WebGPU.
   - **Tier 3 (Instant Zero-Download):** Deterministic Extractive Hybrid Orama RAG + Telemetry Rule Advisor available immediately with zero model downloads.
3. **4-Layer Strict Guardrail Pipeline:**
   - **Layer 1 (Pre-LLM Gate):** Regex prompt-injection filter + `bge-small-en-v1.5` cosine similarity check against domain centroids ($T_{\text{domain}} \ge 0.38$) + Orama BM25 relevance check. Off-topic or adversarial prompts fail closed deterministically before any LLM runs.
   - **Layer 2 (Read-Only Telemetry Grounding):** Inject a sanitized `<lab_telemetry>` XML block containing numeric/enum simulator states while stripping arbitrary user filenames or untrusted text.
   - **Layer 3 (Constrained Generation):** System prompt restricting claims to retrieved chunks and `<lab_telemetry>`, `temperature: 0.1`, strict JSON schema (`{ answer, citations, suggestedActions }`).
   - **Layer 4 (Post-Generation Verification):** Reject any response citing a `chunk_id` absent from the retrieved top-$k$ set or failing JSON validation, falling back to an Extractive RAG card or deterministic refusal.

## Consequences

- **Positive:** Guarantees `$0/month` AI tutoring, protects baseline `< 250 MB` RAM via lazy opt-in weight loading, prevents hallucinated citations, and achieves `>= 98%` block rate on off-topic and prompt-injection benchmarks.
- **Tradeoff:** Requires offline index generation (`packages/kb-pipeline`) and domain threshold calibration (`T_domain`) whenever the KB corpus is updated.
