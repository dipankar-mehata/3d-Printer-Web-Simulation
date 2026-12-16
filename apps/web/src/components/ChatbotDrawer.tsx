import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Bot, Send, Shield, ShieldAlert, Sparkles, X } from 'lucide-react';
import type { InferenceTier } from '@lab/protocol';
import { buildSanitizedTelemetrySnapshot, useLabStore } from '../store/useLabStore';
import { AiWorkerBridge } from '../workers/aiBridge';

export function ChatbotDrawer() {
  const open = useLabStore((s) => s.chatDrawerOpen);
  const setOpen = useLabStore((s) => s.setChatDrawerOpen);
  const messages = useLabStore((s) => s.chatMessages);
  const inferenceTier = useLabStore((s) => s.inferenceTier);
  const aiReady = useLabStore((s) => s.aiReady);
  const aiGenerating = useLabStore((s) => s.aiGenerating);
  const aiStatusText = useLabStore((s) => s.aiStatusText);

  const setInferenceTier = useLabStore((s) => s.setInferenceTier);
  const addChatMessage = useLabStore((s) => s.addChatMessage);
  const setAiState = useLabStore((s) => s.setAiState);
  const markObjectiveComplete = useLabStore((s) => s.markObjectiveComplete);

  const activeLab = useLabStore((s) => s.activeLab);
  const slicer = useLabStore((s) => s.slicer);
  const machine = useLabStore((s) => s.machine);
  const activeFaults = useLabStore((s) => s.activeFaults);
  const model = useLabStore((s) => s.model);
  const snapshot = buildSanitizedTelemetrySnapshot({
    ...useLabStore.getState(),
    activeLab,
    slicer,
    machine,
    activeFaults,
    model,
  });
  const aiBridgeRef = useRef<AiWorkerBridge | null>(null);
  const [input, setInput] = useState('');
  const [expandedCitationKey, setExpandedCitationKey] = useState<string | null>(null);

  useEffect(() => {
    const bridge = new AiWorkerBridge({
      onReady: (info) => {
        setInferenceTier(info.activeTier);
        setAiState({
          aiReady: true,
          aiGenerating: false,
          aiStatusText: `Orama KB online (${info.chunkCount} chunks) • ${info.activeTier.toUpperCase()}`,
        });
      },
      onProgress: (info) => {
        setAiState({
          aiGenerating: true,
          aiStatusText: info.statusText,
        });
      },
      onAnswer: (payload) => {
        setAiState({ aiGenerating: false });
        addChatMessage({
          id: `asst-${Date.now()}`,
          role: 'assistant',
          content: payload.answer,
          timestamp: Date.now(),
          guardrailStatus: payload.guardrailStatus,
          tierUsed: payload.tierUsed,
          citations: payload.citations,
          suggestedActions: payload.suggestedActions,
        });
        if (payload.guardrailStatus === 'allowed' && payload.citations.length > 0) {
          markObjectiveComplete('ai_consulted');
        }
      },
      onError: (message) => {
        setAiState({ aiGenerating: false, aiStatusText: `Error: ${message}` });
      },
    });
    aiBridgeRef.current = bridge;
    return () => {
      bridge.dispose();
      aiBridgeRef.current = null;
    };
  }, [addChatMessage, markObjectiveComplete, setAiState, setInferenceTier]);

  if (!open) return null;

  const submitQuery = (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query || !aiBridgeRef.current || !aiReady) return;
    setInput('');
    setAiState({ aiGenerating: true });
    addChatMessage({
      id: `user-${Date.now()}`,
      role: 'user',
      content: query,
      timestamp: Date.now(),
    });
    const freshSnapshot = buildSanitizedTelemetrySnapshot(useLabStore.getState());
    aiBridgeRef.current.query(query, freshSnapshot);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitQuery(input);
  };

  return (
    <aside
      data-testid="chatbot-drawer"
      className="fixed inset-x-2.5 bottom-2.5 top-[62px] z-40 flex flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] shadow-xl backdrop-blur-xl sm:left-auto sm:right-3 sm:w-[360px] lg:static lg:inset-auto lg:z-20 lg:h-full lg:w-[356px] lg:shrink-0"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Bot className="h-4 w-4 text-[var(--text-secondary)]" />
          <span>Guardrailed AI Lab Assistant</span>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="touch-target rounded-lg p-1 text-[var(--text-secondary)] transition hover:bg-[var(--bg-recessed)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sanitized Telemetry Context Pills */}
      <div className="flex flex-wrap gap-1 border-b border-[#E4E4E7] bg-[#F3F4F6]/70 p-2 text-[10px] tabular-nums">
        <span className="flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-1.5 py-0.5 font-medium text-[#111113]">
          <Shield className="h-3 w-3 text-[#52525B]" /> Read-Only Telemetry
        </span>
        <span className="rounded-md bg-white px-1.5 py-0.5 text-[#52525B] border border-[#E4E4E7]">
          {snapshot.polymer} ({snapshot.nozzleTempTarget}/{snapshot.bedTempTarget}°C)
        </span>
        <span className="rounded-md bg-white px-1.5 py-0.5 text-[#52525B] border border-[#E4E4E7]">
          Z: {snapshot.zOffsetMm.toFixed(2)}mm
        </span>
        <span className="rounded-md bg-white px-1.5 py-0.5 text-[#52525B] border border-[#E4E4E7]">
          Overhang: {(snapshot.overhangRatio * 100).toFixed(1)}%
        </span>
        {snapshot.activeFaults.length > 0 && (
          <span className="rounded-md border border-red-600/30 bg-red-50 px-1.5 py-0.5 font-medium text-red-700">
            Faults: {snapshot.activeFaults.join(', ')}
          </span>
        )}
      </div>

      {/* Tier Selector & Status */}
      <div className="space-y-1 border-b border-[#E4E4E7] px-3 py-2 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#71717A]">Inference Tier:</span>
          <select
            aria-label="AI Inference Tier"
            data-testid="ai-tier-selector"
            value={inferenceTier}
            onChange={(e) => {
              const tier = e.target.value as InferenceTier;
              setInferenceTier(tier);
              aiBridgeRef.current?.setTier(tier);
            }}
            className="rounded-lg border border-[#E4E4E7] bg-[#F3F4F6] px-2 py-0.5 text-[#111113] focus:border-[#111113] focus:outline-none"
          >
            <option value="extractive">Tier 3: Instant Extractive RAG ($0 DL)</option>
            <option value="cpu-wasm">Tier 2: CPU WASM (SmolLM2-360M)</option>
            <option value="webgpu">Tier 1: WebGPU (Qwen2.5-1.5B MLC)</option>
          </select>
        </div>
        <div data-testid="ai-status-text" className="truncate font-mono text-[10px] text-[#71717A]">
          {aiStatusText}
        </div>
      </div>

      {/* Chat Thread */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {messages.map((m) => (
          <div
            key={m.id}
            data-testid={`chat-msg-${m.role}`}
            className={`space-y-2 rounded-xl p-2.5 ${
              m.role === 'user'
                ? 'ml-8 bg-[#111113] text-white'
                : m.guardrailStatus === 'blocked_injection' ||
                    m.guardrailStatus === 'blocked_off_topic'
                  ? 'mr-2 border border-red-600/30 bg-red-50/70 text-[#111113]'
                  : 'mr-2 border border-[#E4E4E7] bg-[#F3F4F6]/80 text-[#111113]'
            }`}
          >
            {m.role === 'assistant' && m.guardrailStatus && (
              <div className="flex items-center justify-between text-[10px]">
                <span
                  data-testid="guardrail-badge"
                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                    m.guardrailStatus === 'blocked_injection' ||
                    m.guardrailStatus === 'blocked_off_topic'
                      ? 'bg-red-100 text-red-700'
                      : 'border border-[#E4E4E7] bg-white text-[#52525B]'
                  }`}
                >
                  {m.guardrailStatus === 'blocked_injection' ||
                  m.guardrailStatus === 'blocked_off_topic' ? (
                    <ShieldAlert className="h-3 w-3" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {m.guardrailStatus}
                </span>
                {m.tierUsed && (
                  <span className="font-mono uppercase text-[#71717A]">{m.tierUsed}</span>
                )}
              </div>
            )}

            <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>

            {/* Verified Clickable KB Citations */}
            {m.citations && m.citations.length > 0 && (
              <div className="space-y-1.5 border-t border-[#E4E4E7] pt-2">
                <div className="flex items-center gap-1 text-[10px] font-medium text-[#52525B]">
                  <BookOpen className="h-3 w-3" />
                  Verified Manual Citations:
                </div>
                <div className="flex flex-wrap gap-1">
                  {m.citations.map((cit) => {
                    const key = `${m.id}-${cit.chunkId}`;
                    const expanded = expandedCitationKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        data-testid={`citation-chip-${cit.chunkId}`}
                        onClick={() => setExpandedCitationKey(expanded ? null : key)}
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition ${
                          expanded
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-[#E4E4E7] bg-white text-[#111113] hover:bg-[#EAECEF]'
                        }`}
                      >
                        [{cit.chunkId}]
                      </button>
                    );
                  })}
                </div>
                {m.citations.map((cit) => {
                  const key = `${m.id}-${cit.chunkId}`;
                  if (expandedCitationKey !== key) return null;
                  return (
                    <div
                      key={`${key}-card`}
                      data-testid="citation-detail-card"
                      className="rounded-lg border border-[#E4E4E7] bg-white p-2 text-[11px] text-[#52525B]"
                    >
                      <div className="font-semibold text-[#111113]">
                        {cit.title} — {cit.section}
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-[#71717A]">
                        {cit.snippet}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {m.suggestedActions && m.suggestedActions.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {m.suggestedActions.map((act) => (
                  <span
                    key={act}
                    className="rounded-md border border-[#E4E4E7] bg-white px-1.5 py-0.5 text-[10px] text-[#52525B]"
                  >
                    → {act}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2 border-t border-[#E4E4E7] bg-white p-2.5">
        <input
          type="text"
          data-testid="ai-query-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={!aiReady || aiGenerating}
          placeholder="Ask about leveling, warping, G-code, or tree supports..."
          className="flex-1 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6] px-3 py-1.5 text-xs text-[#111113] placeholder:text-[#71717A] focus:border-[#111113] focus:bg-white focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          data-testid="ai-send-btn"
          disabled={!aiReady || aiGenerating}
          className="rounded-xl bg-[#111113] px-3 py-1.5 text-white transition hover:bg-[#27272A] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </aside>
  );
}
