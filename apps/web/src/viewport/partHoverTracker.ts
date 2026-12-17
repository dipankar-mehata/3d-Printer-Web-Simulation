import type * as THREE from 'three';
import type { PrinterPartMetadata } from './PrinterRig';

export const HOVER_INSPECT_THRESHOLD_MS = 4000;

export interface ActivePartInspection {
  meta: PrinterPartMetadata;
  object: THREE.Object3D | null;
  clientX: number;
  clientY: number;
}

export class PartHoverTracker {
  private candidateMeta: PrinterPartMetadata | null = null;
  private candidateObject: THREE.Object3D | null = null;
  private hoverStartMs = 0;
  private activeInspection: ActivePartInspection | null = null;
  private dismissedPartId: string | null = null;
  private readonly thresholdMs: number;

  constructor(thresholdMs = HOVER_INSPECT_THRESHOLD_MS) {
    this.thresholdMs = thresholdMs;
  }

  public getActive(): ActivePartInspection | null {
    return this.activeInspection;
  }

  public update(
    nowMs: number,
    hitMeta: PrinterPartMetadata | null,
    hitObject: THREE.Object3D | null,
    clientX: number,
    clientY: number,
  ): { changed: boolean; active: ActivePartInspection | null } {
    if (!hitMeta) {
      const had = this.activeInspection !== null || this.candidateMeta !== null;
      this.candidateMeta = null;
      this.candidateObject = null;
      this.hoverStartMs = 0;
      this.dismissedPartId = null;
      if (this.activeInspection !== null) {
        this.activeInspection = null;
        return { changed: true, active: null };
      }
      return { changed: false && had, active: null };
    }

    if (this.dismissedPartId === hitMeta.id) {
      return { changed: false, active: null };
    }

    if (!this.candidateMeta || this.candidateMeta.id !== hitMeta.id) {
      this.dismissedPartId = null;
      this.candidateMeta = hitMeta;
      this.candidateObject = hitObject;
      this.hoverStartMs = nowMs;
      if (this.activeInspection !== null) {
        this.activeInspection = null;
        return { changed: true, active: null };
      }
      return { changed: false, active: null };
    }

    // Same part continuously hovered
    this.candidateObject = hitObject;
    if (!this.activeInspection && nowMs - this.hoverStartMs > this.thresholdMs) {
      this.activeInspection = {
        meta: hitMeta,
        object: this.candidateObject,
        clientX,
        clientY,
      };
      return { changed: true, active: this.activeInspection };
    }

    return { changed: false, active: this.activeInspection };
  }

  public select(
    hitMeta: PrinterPartMetadata | null,
    hitObject: THREE.Object3D | null,
    clientX: number,
    clientY: number,
  ): { changed: boolean; active: ActivePartInspection | null } {
    if (!hitMeta) {
      return this.reset();
    }
    this.dismissedPartId = null;
    this.candidateMeta = hitMeta;
    this.candidateObject = hitObject;
    this.activeInspection = {
      meta: hitMeta,
      object: hitObject,
      clientX,
      clientY,
    };
    return { changed: true, active: this.activeInspection };
  }

  public dismiss(): { changed: boolean; active: null } {
    const wasActive = this.activeInspection !== null;
    this.dismissedPartId = this.activeInspection?.meta.id ?? this.candidateMeta?.id ?? null;
    this.activeInspection = null;
    return { changed: wasActive, active: null };
  }

  public reset(): { changed: boolean; active: null } {
    const wasActive = this.activeInspection !== null;
    this.candidateMeta = null;
    this.candidateObject = null;
    this.hoverStartMs = 0;
    this.dismissedPartId = null;
    this.activeInspection = null;
    return { changed: wasActive, active: null };
  }
}
