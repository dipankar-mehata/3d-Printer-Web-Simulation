import type {
  ModelTransform,
  SlicerParams,
  SlicerRequest,
  SlicerResponse,
} from '@lab/protocol';

export interface SlicerBridgeCallbacks {
  onReady?: (abiVersion: string, simd: boolean) => void;
  onProgress?: (info: Extract<SlicerResponse, { type: 'SLICE_PROGRESS' }>) => void;
  onRepairedMesh?: (info: {
    isWatertight: boolean;
    repairedTriangleCount: number;
    overhangRatio: number;
  }) => void;
  onBatch?: (batch: Extract<SlicerResponse, { type: 'SLICE_BATCH' }>) => void;
  onDone?: (done: Extract<SlicerResponse, { type: 'SLICE_DONE' }>) => void;
  onError?: (message: string) => void;
}

export class SlicerWorkerBridge {
  private worker: Worker;
  private callbacks: SlicerBridgeCallbacks;
  private activeJobId = 0;
  private activeRequestId: string | null = null;

  constructor(callbacks: SlicerBridgeCallbacks) {
    this.callbacks = callbacks;
    this.worker = new Worker(new URL('./slicer.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event: MessageEvent<SlicerResponse>) => {
      const msg = event.data;
      if (msg.type === 'SLICE_READY') {
        this.callbacks.onReady?.(msg.wasmAbiVersion, msg.simdEnabled);
        return;
      }
      if ('jobId' in msg && typeof msg.jobId === 'number' && msg.jobId !== this.activeJobId) {
        return;
      }
      if (msg.type === 'SLICE_PROGRESS') {
        this.callbacks.onProgress?.(msg);
      } else if (msg.type === 'SLICE_REPAIRED_MESH') {
        this.callbacks.onRepairedMesh?.(msg);
      } else if (msg.type === 'SLICE_BATCH') {
        this.callbacks.onBatch?.(msg);
      } else if (msg.type === 'SLICE_DONE') {
        this.callbacks.onDone?.(msg);
      } else if (msg.type === 'SLICE_ERROR') {
        this.callbacks.onError?.(msg.message);
      }
    };

    this.worker.postMessage({
      type: 'SLICE_INIT',
      requestId: 'slicer-init',
    } satisfies SlicerRequest);
  }

  public startSlice(
    positions: Float32Array,
    indices: Uint32Array,
    transform: ModelTransform,
    params: SlicerParams,
    bedSizeMm: [number, number] = [220, 220],
    autoBedLevelingEnabled = true,
  ): string {
    if (this.activeRequestId) {
      this.abort(this.activeRequestId, this.activeJobId);
    }
    this.activeJobId += 1;
    const jobId = this.activeJobId;
    const requestId = `slice-${jobId}-${Date.now()}`;
    this.activeRequestId = requestId;
    const req: SlicerRequest = {
      type: 'SLICE_START',
      requestId,
      jobId,
      positions,
      indices,
      transform,
      params,
      bedSizeMm,
      autoBedLevelingEnabled,
    };
    this.worker.postMessage(req, [positions.buffer, indices.buffer]);
    return requestId;
  }

  public abort(requestId: string, jobId?: number): void {
    this.worker.postMessage({
      type: 'SLICE_ABORT',
      requestId,
      jobId: jobId ?? this.activeJobId,
    } satisfies SlicerRequest);
  }

  public dispose(): void {
    this.worker.terminate();
  }
}
