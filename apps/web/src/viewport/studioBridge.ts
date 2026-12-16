import type { GcodeTimeline, ModelTransform } from '@lab/protocol';
import type { ModelStudioScene } from './ModelStudioScene';

let activeStudioScene: ModelStudioScene | null = null;
let onCustomFileForwarder: ((file: File) => Promise<void>) | null = null;
let onBufferForwarder:
  | ((
      buffer: ArrayBuffer,
      displayName: string,
      fileKey: string,
      sourceUrl: string | null,
      bedOffsetMm?: [number, number],
    ) => Promise<void>)
  | null = null;

export function registerStudioScene(scene: ModelStudioScene | null): void {
  activeStudioScene = scene;
}

export function getStudioScene(): ModelStudioScene | null {
  return activeStudioScene;
}

export function registerModelForwarders(handlers: {
  onFile: (file: File) => Promise<void>;
  onBuffer: (
    buffer: ArrayBuffer,
    displayName: string,
    fileKey: string,
    sourceUrl: string | null,
    bedOffsetMm?: [number, number],
  ) => Promise<void>;
} | null): void {
  onCustomFileForwarder = handlers?.onFile ?? null;
  onBufferForwarder = handlers?.onBuffer ?? null;
}

export async function forwardFileUpload(file: File): Promise<void> {
  if (onCustomFileForwarder) {
    await onCustomFileForwarder(file);
  }
}

export async function forwardModelBuffer(
  buffer: ArrayBuffer,
  displayName: string,
  fileKey: string,
  sourceUrl: string | null,
  bedOffsetMm?: [number, number],
): Promise<void> {
  if (onBufferForwarder) {
    await onBufferForwarder(buffer, displayName, fileKey, sourceUrl, bedOffsetMm);
  }
}

export function syncStudioTimeline(timeline: GcodeTimeline | null): void {
  if (!activeStudioScene) return;
  if (!timeline) activeStudioScene.clearSlicePreview();
  else activeStudioScene.loadCompiledTimeline(timeline);
}

export function syncStudioTransform(transform: ModelTransform): void {
  activeStudioScene?.applyTransform(transform);
}
