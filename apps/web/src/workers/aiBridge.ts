import type {
  AiRequest,
  AiResponse,
  AssistantResponsePayload,
  InferenceTier,
  SanitizedLabTelemetry,
} from '@lab/protocol';

export interface AiBridgeCallbacks {
  onReady?: (info: {
    chunkCount: number;
    activeTier: InferenceTier;
    webGpuAvailable: boolean;
  }) => void;
  onProgress?: (info: { tier: InferenceTier; progress: number; statusText: string }) => void;
  onAnswer?: (payload: AssistantResponsePayload) => void;
  onError?: (message: string) => void;
}

export class AiWorkerBridge {
  private worker: Worker;
  private callbacks: AiBridgeCallbacks;

  constructor(callbacks: AiBridgeCallbacks) {
    this.callbacks = callbacks;
    this.worker = new Worker(new URL('./ai.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event: MessageEvent<AiResponse>) => {
      const msg = event.data;
      if (msg.type === 'AI_READY') {
        this.callbacks.onReady?.(msg);
      } else if (msg.type === 'AI_LOAD_PROGRESS') {
        this.callbacks.onProgress?.(msg);
      } else if (msg.type === 'AI_ANSWER') {
        this.callbacks.onAnswer?.(msg.payload);
      } else if (msg.type === 'AI_ERROR') {
        this.callbacks.onError?.(msg.message);
      }
    };

    const base = import.meta.env?.BASE_URL ?? '/';
    this.worker.postMessage({
      type: 'AI_INIT',
      requestId: 'ai-init',
      indexUrl: `${base}kb/kb-index.orama.json`,
      centroidsUrl: `${base}kb/kb-centroids.json`,
    } satisfies AiRequest);
  }

  public setTier(tier: InferenceTier): void {
    this.worker.postMessage({
      type: 'AI_SET_TIER',
      requestId: `tier-${Date.now()}`,
      tier,
    } satisfies AiRequest);
  }

  public query(queryText: string, telemetry: SanitizedLabTelemetry): void {
    this.worker.postMessage({
      type: 'AI_QUERY',
      requestId: `q-${Date.now()}`,
      query: queryText,
      telemetry,
    } satisfies AiRequest);
  }

  public dispose(): void {
    this.worker.terminate();
  }
}
