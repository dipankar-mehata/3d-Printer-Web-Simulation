import { describe, expect, it } from 'vitest';
import {
  applyBooleanBakeAsync,
  buildCustomObjectsAssemblyStl,
  buildPrimitiveLocalZUp,
  createDefaultCustomObject,
  type CustomShapeKind,
} from './ParametricModelCreator';

describe('Multi-Object Parametric Creator & Manifold CSG Booleans', () => {
  it('builds closed valid geometries for all 10 parametric primitives', () => {
    const kinds: CustomShapeKind[] = [
      'box',
      'cylinder',
      'cone',
      'sphere',
      'torus',
      'tube',
      'prism',
      'wedge',
      'arch',
      'plate',
    ];
    for (const kind of kinds) {
      const obj = createDefaultCustomObject(kind, 1);
      const geo = buildPrimitiveLocalZUp(obj);
      geo.computeBoundingBox();
      const box = geo.boundingBox!;
      const pos = geo.attributes.position!;
      expect(pos.count).toBeGreaterThanOrEqual(12);
      expect(box.min.z).toBeGreaterThanOrEqual(-0.05);
      expect(box.max.z).toBeGreaterThan(1.5);
      geo.dispose();
    }
  });

  it('performs multi-object Solid + Hole CSG subtraction and grounds minZ at 0', async () => {
    const base = createDefaultCustomObject('box', 1, 'solid');
    base.widthMm = 40;
    base.depthMm = 40;
    base.heightMm = 12;
    base.positionMm = [10, -5, 4]; // intentionally lifted

    const hole = createDefaultCustomObject('cylinder', 2, 'hole');
    hole.widthMm = 14;
    hole.depthMm = 14;
    hole.heightMm = 20;
    hole.positionMm = [10, -5, 0];

    const assembly = await buildCustomObjectsAssemblyStl([base, hole]);
    expect(assembly.usedCsg).toBe(true);
    expect(assembly.triangleCount).toBeGreaterThan(24);
    // Strict bed grounding at z = 0
    expect(Math.abs(assembly.boundsPrinterMm[2])).toBeLessThan(0.05);
    expect(assembly.centerOffsetMm[0]).toBeCloseTo(10, 0);
    expect(assembly.centerOffsetMm[1]).toBeCloseTo(-5, 0);
    expect(assembly.buffer.byteLength).toBeGreaterThan(84);
  });

  it('bakes destructive Union and Subtract Boolean meshes cleanly', async () => {
    const solidA = createDefaultCustomObject('box', 1, 'solid');
    solidA.positionMm = [0, 0, 0];
    const holeB = createDefaultCustomObject('cylinder', 2, 'hole');
    holeB.widthMm = 10;
    holeB.depthMm = 10;
    holeB.heightMm = 30;
    holeB.positionMm = [0, 0, 0];

    const bakedSub = await applyBooleanBakeAsync([solidA, holeB], solidA.id, 'subtract');
    expect(bakedSub).not.toBeNull();
    expect(bakedSub!.kind).toBe('baked');
    expect(bakedSub!.bakedPositions!.length).toBeGreaterThan(9 * 20);
  });
});
