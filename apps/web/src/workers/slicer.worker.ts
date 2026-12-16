import type { SlicerRequest, SlicerResponse } from '@lab/protocol';
import Module, { type ManifoldToplevel } from 'manifold-3d';
import manifoldWasmUrl from 'manifold-3d/manifold.wasm?url';
import initSlicerWasm, {
  slice_mesh_streaming,
  slicer_abi_version,
  slicer_simd_enabled,
  validate_and_align_mesh,
} from '../wasm/pkg/slicer_wasm';

let initialized = false;
let manifoldModule: ManifoldToplevel | null = null;
let activeAbortId: string | null = null;
let latestJobId = 0;

async function ensureInitialized(): Promise<void> {
  if (initialized) return;
  await initSlicerWasm();
  try {
    const mod = await Module({ locateFile: () => manifoldWasmUrl });
    mod.setup();
    manifoldModule = mod;
  } catch {
    manifoldModule = null;
  }
  initialized = true;
}

function tryRepairWithManifold(
  positions: Float32Array,
  indices: Uint32Array,
): { positions: Float32Array; indices: Uint32Array; repairedByManifold: boolean } {
  if (!manifoldModule) {
    return { positions, indices, repairedByManifold: false };
  }
  try {
    const rawMesh = new manifoldModule.Mesh({
      numProp: 3,
      vertProperties: positions,
      triVerts: indices,
    });
    const merged = rawMesh.merge();
    const manifold = new manifoldModule.Manifold(merged);
    if (!manifold.isEmpty() && manifold.numTri() > 0) {
      const out = manifold.getMesh();
      const outPos = new Float32Array(out.vertProperties);
      const outIdx = new Uint32Array(out.triVerts);
      manifold.delete();
      return { positions: outPos, indices: outIdx, repairedByManifold: true };
    }
    manifold.delete();
  } catch {
    // Non-manifold open meshes fall back cleanly to slicer-wasm's edge-repair aligner
  }
  return { positions, indices, repairedByManifold: false };
}

self.onmessage = async (event: MessageEvent<SlicerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'SLICE_INIT') {
      await ensureInitialized();
      self.postMessage({
        type: 'SLICE_READY',
        requestId: msg.requestId,
        wasmAbiVersion: slicer_abi_version(),
        simdEnabled: slicer_simd_enabled(),
      } satisfies SlicerResponse);
      return;
    }

    if (msg.type === 'SLICE_ABORT') {
      activeAbortId = msg.requestId;
      if (typeof msg.jobId === 'number' && msg.jobId >= latestJobId) {
        latestJobId = msg.jobId + 1;
      }
      return;
    }

    if (msg.type === 'SLICE_START') {
      const myJobId = msg.jobId ?? ++latestJobId;
      latestJobId = Math.max(latestJobId, myJobId);
      await ensureInitialized();
      if (myJobId !== latestJobId || activeAbortId === msg.requestId) return;
      activeAbortId = null;

      const rawTriCount = Math.floor(msg.indices.length / 3);
      self.postMessage({
        type: 'SLICE_PROGRESS',
        requestId: msg.requestId,
        jobId: myJobId,
        stage: 'preparing',
        progress: 0.08,
        detail:
          rawTriCount > 120_000
            ? `Aligning ${(rawTriCount / 1000).toFixed(0)}k triangles in WASM...`
            : 'Repairing & aligning mesh...',
      } satisfies SlicerResponse);

      // Above 120k triangles, bypass JS manifold heap duplication and let Rust mesh_repair run directly
      const repaired =
        rawTriCount <= 120_000
          ? tryRepairWithManifold(msg.positions, msg.indices)
          : { positions: msg.positions, indices: msg.indices, repairedByManifold: false };
      if (myJobId !== latestJobId || activeAbortId === msg.requestId) return;
      const report = validate_and_align_mesh(
        repaired.positions,
        repaired.indices,
        msg.params.overhangThresholdDeg,
      ) as {
        triangle_count: number;
        is_watertight: boolean;
        overhang_ratio: number;
        bounds: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
      };

      self.postMessage({
        type: 'SLICE_PROGRESS',
        requestId: msg.requestId,
        jobId: myJobId,
        stage: 'slicing',
        progress: 0.16,
        detail: 'Running O(N+K) sweep-line & RDP contour simplification...',
      } satisfies SlicerResponse);

      self.postMessage({
        type: 'SLICE_REPAIRED_MESH',
        requestId: msg.requestId,
        jobId: myJobId,
        isWatertight: report.is_watertight || repaired.repairedByManifold,
        repairedTriangleCount: report.triangle_count,
        overhangRatio: report.overhang_ratio,
        boundingBoxMm: [
          report.bounds.min.x,
          report.bounds.min.y,
          report.bounds.min.z,
          report.bounds.max.x,
          report.bounds.max.y,
          report.bounds.max.z,
        ],
      } satisfies SlicerResponse);

      let abortedDuringStream = false;
      const summary = slice_mesh_streaming(
        repaired.positions,
        repaired.indices,
        {
          layerHeightMm: msg.params.layerHeightMm,
          lineWidthMm: msg.params.lineWidthMm,
          wallCount: msg.params.wallCount,
          topBottomLayers: msg.params.topBottomLayers,
          infillDensityPercent: msg.params.infillDensityPercent,
          infillPattern: msg.params.infillPattern,
          infillAngleDeg: msg.params.infillAngleDeg ?? 45,
          printSpeedMmS: msg.params.printSpeedMmS,
          travelSpeedMmS: msg.params.travelSpeedMmS,
          firstLayerSpeedMmS: msg.params.firstLayerSpeedMmS,
          nozzleTempC: msg.params.nozzleTempC,
          bedTempC: msg.params.bedTempC,
          fanPercent: msg.params.fanPercent,
          retractionDistanceMm: msg.params.retractionDistanceMm,
          retractionSpeedMmS: msg.params.retractionSpeedMmS,
          adhesionType: 'none',
          brimWidthMm: 0,
          supportsEnabled: msg.params.supportsEnabled,
          supportStyle: msg.params.supportStyle ?? 'tree',
          supportDensityPercent: msg.params.supportDensityPercent ?? 20,
          overhangThresholdDeg: msg.params.overhangThresholdDeg,
          treeBranchAngleDeg: msg.params.treeBranchAngleDeg,
          treeMergeDistanceMm: msg.params.treeMergeDistanceMm,
          treeTipDiameterMm: msg.params.treeTipDiameterMm,
          filamentDiameterMm: 1.75,
          autoBedLevelingEnabled: msg.autoBedLevelingEnabled ?? true,
        },
        (batch: {
          progress: number;
          layerStart: number;
          layerEnd: number;
          totalLayers: number;
          treeSegments: Float32Array;
          toolpathSegments: Float32Array;
          gcodeChunk: string;
        }) => {
          if (activeAbortId === msg.requestId || myJobId !== latestJobId) {
            abortedDuringStream = true;
            return;
          }
          const treeCopy = new Float32Array(batch.treeSegments);
          const tpCopy = new Float32Array(batch.toolpathSegments);
          const resp: SlicerResponse = {
            type: 'SLICE_BATCH',
            requestId: msg.requestId,
            jobId: myJobId,
            progress: Math.max(0.2, batch.progress),
            totalLayers: batch.totalLayers,
            treeBranches: {
              layerStart: batch.layerStart,
              layerEnd: batch.layerEnd,
              segments: treeCopy,
            },
            toolpaths: {
              layerStart: batch.layerStart,
              layerEnd: batch.layerEnd,
              segments: tpCopy,
            },
            gcodeChunk: batch.gcodeChunk,
          };
          self.postMessage(resp, [treeCopy.buffer, tpCopy.buffer]);
        },
      ) as {
        totalLayers: number;
        estimatedDurationSec: number;
        estimatedFilamentMm: number;
        fullGcode: string;
      };

      if (abortedDuringStream || activeAbortId === msg.requestId || myJobId !== latestJobId) {
        return;
      }

      const filamentAreaMm2 = Math.PI * (1.75 * 0.5) ** 2;
      const density =
        msg.params.polymer === 'ABS'
          ? 1.04
          : msg.params.polymer === 'PETG'
            ? 1.27
            : 1.24;
      const estGrams = ((summary.estimatedFilamentMm * filamentAreaMm2) / 1000) * density;

      self.postMessage({
        type: 'SLICE_DONE',
        requestId: msg.requestId,
        jobId: myJobId,
        totalLayers: summary.totalLayers,
        estimatedDurationSec: Math.round(summary.estimatedDurationSec),
        estimatedFilamentMm: Math.round(summary.estimatedFilamentMm),
        estimatedFilamentGrams: Math.round(estGrams * 10) / 10,
        fullGcode: summary.fullGcode,
      } satisfies SlicerResponse);
    }
  } catch (err) {
    self.postMessage({
      type: 'SLICE_ERROR',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    } satisfies SlicerResponse);
  }
};
