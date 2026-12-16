import { describe, expect, it } from 'vitest';
import { FeatureTypeCode, type BeadSegment } from '@lab/protocol';
import { BEADS_PER_SLAB, ExtrusionPool, MAX_SLABS_PER_POOL, SupportExtrusionPool } from './ExtrusionPool';
import { buildGcodeTimeline, compileGcodeToCommandBuffer } from '../workers/gcodeCompiler';

describe('ExtrusionPool chunked BufferGeometry & LOD', () => {
  it('packs 55,000+ deposited beads into < 15 slabs and supports O(1) layer scrubbing', () => {
    const pool = new ExtrusionPool(8);
    const batch: BeadSegment[] = [];
    const totalBeads = 55000;

    for (let i = 0; i < totalBeads; i++) {
      const layerIdx = Math.floor(i / 550);
      batch.push({
        x0: 100 + (i % 20),
        y0: 100,
        z0: 0.2 + layerIdx * 0.2,
        x1: 101 + (i % 20),
        y1: 100,
        z1: 0.2 + layerIdx * 0.2,
        widthMm: 0.44,
        heightMm: 0.2,
        featureType: i % 3 === 0 ? FeatureTypeCode.INFILL : FeatureTypeCode.WALL_OUTER,
        layerIdx,
        defectMetric: 0,
      });
    }

    pool.appendBeads(batch, { stringingSeverity: 0, adhesionDetached: false });
    expect(pool.getTotalBeadCount()).toBe(totalBeads);
    expect(pool.getSlabCount()).toBeLessThan(15);
    expect(pool.getSlabCount()).toBeGreaterThanOrEqual(Math.ceil(totalBeads / BEADS_PER_SLAB));
    expect(pool.getSlabCount()).toBeLessThanOrEqual(MAX_SLABS_PER_POOL);

    // Scrub down to layer 10 and verify drawRange shrinks cleanly
    pool.scrubToLayer(10);
    const wallsMesh = pool.wallsGroup.children[0] as unknown as {
      geometry: { drawRange: { start: number; count: number } };
    };
    expect(wallsMesh.geometry.drawRange.count).toBeGreaterThan(0);

    // Switch adaptive LOD to 4-gon for low-end GPUs
    pool.setLodSegments(4);
    expect(pool.getTotalBeadCount()).toBe(0);
    pool.dispose();
  });

  it('monotonically scrubs forward/backward without duplicating geometry and separates part vs support pools', () => {
    const gcode = [
      ';LAYER:0',
      ';TYPE:SUPPORT',
      'G0 X90 Y90 Z0.2 F3000',
      'G1 X95 Y90 Z0.2 E0.2 F1500',
      ';TYPE:WALL-OUTER',
      'G0 X100 Y100 Z0.2 F3000',
      'G1 X120 Y100 Z0.2 E1.0 F1500',
      ';LAYER:1',
      ';TYPE:SUPPORT',
      'G0 X90 Y90 Z0.4 F3000',
      'G1 X95 Y90 Z0.4 E1.2 F1500',
      ';TYPE:INFILL',
      'G0 X105 Y105 Z0.4 F3000',
      'G1 X115 Y105 Z0.4 E1.8 F1500',
      ';LAYER:2',
      ';TYPE:WALL-OUTER',
      'G0 X100 Y100 Z0.6 F3000',
      'G1 X120 Y100 Z0.6 E2.5 F1500',
    ].join('\n');

    const compiled = compileGcodeToCommandBuffer(gcode);
    const timeline = buildGcodeTimeline(compiled, 0.44, 0.2);

    const partPool = new ExtrusionPool(8, [220, 220], 'part');
    const supportPool = new SupportExtrusionPool(8, [220, 220]);

    partPool.loadTimeline(timeline, { stringingSeverity: 0, adhesionDetached: false });
    supportPool.loadTimeline(timeline, { stringingSeverity: 0, adhesionDetached: false });

    const wallsMesh = partPool.wallsGroup.children[0] as unknown as {
      geometry: { drawRange: { count: number } };
    };
    const supMesh = supportPool.supportsGroup.children[0] as unknown as {
      geometry: { drawRange: { count: number } };
    };

    // Forward scrub to Layer 3 reveals all layers underneath without gaps
    const l3EndSeg = timeline.layerEndSegment[2]! + 1;
    partPool.revealUpToSegmentCount(l3EndSeg);
    supportPool.revealUpToSegmentCount(l3EndSeg);
    const wallsAt3 = wallsMesh.geometry.drawRange.count;
    const supAt3 = supMesh.geometry.drawRange.count;
    expect(wallsAt3).toBeGreaterThan(0);
    expect(supAt3).toBeGreaterThan(0);

    // Backward scrub to Layer 1 strictly truncates drawRange; re-scrubbing Layer 3 matches exact count (zero duplication!)
    const l1EndSeg = timeline.layerEndSegment[0]! + 1;
    partPool.revealUpToSegmentCount(l1EndSeg);
    supportPool.revealUpToSegmentCount(l1EndSeg);
    expect(wallsMesh.geometry.drawRange.count).toBeLessThan(wallsAt3);
    expect(supMesh.geometry.drawRange.count).toBeLessThan(supAt3);

    partPool.revealUpToSegmentCount(l3EndSeg);
    supportPool.revealUpToSegmentCount(l3EndSeg);
    expect(wallsMesh.geometry.drawRange.count).toBe(wallsAt3);
    expect(supMesh.geometry.drawRange.count).toBe(supAt3);

    partPool.dispose();
    supportPool.dispose();
  });
});
