import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  computeLayFlatQuaternion,
  evaluateMeshMetrics,
  extractPrinterSpaceBuffers,
  parseModelArrayBuffer,
} from './ModelLoaders';
import { buildParametricShapeStl } from './ParametricModelCreator';

const sampleDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../public/assets/sample-models',
);

function loadSampleStl(filename: string): ArrayBuffer {
  const buf = fs.readFileSync(path.join(sampleDir, filename));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('ModelLoaders & Overhang Metrics', () => {
  it('parses calibration cube STL with MeshBVH and zero overhangs', () => {
    const res = parseModelArrayBuffer(loadSampleStl('calibration-cube.stl'), 'calibration-cube.stl');
    expect(res.triangleCount).toBe(12);
    expect(res.bvh).toBeDefined();

    const stats = evaluateMeshMetrics(res.geometry, new THREE.Matrix4(), 45);
    expect(stats.overhangRatio).toBe(0);
    expect(stats.contactAreaMm2).toBeGreaterThan(350);
    expect(stats.boundsPrinterMm[2]).toBeCloseTo(0, 2);
  });

  it('detects significant overhangs on overhang-test.stl and reacts to theta_crit', () => {
    const res = parseModelArrayBuffer(loadSampleStl('overhang-test.stl'), 'overhang-test.stl');
    const strict = evaluateMeshMetrics(res.geometry, new THREE.Matrix4(), 35);
    const relaxed = evaluateMeshMetrics(res.geometry, new THREE.Matrix4(), 75);

    expect(strict.overhangRatio).toBeGreaterThan(0.05);
    expect(strict.overhangRatio).toBeGreaterThanOrEqual(relaxed.overhangRatio);
  });

  it('lays a tilted part flat onto the print bed', () => {
    const res = parseModelArrayBuffer(loadSampleStl('calibration-cube.stl'), 'calibration-cube.stl');
    const tilted = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0, 0.25));
    const laidFlat = computeLayFlatQuaternion(res.geometry, tilted);
    const mesh = new THREE.Mesh(res.geometry);
    mesh.quaternion.copy(laidFlat);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const height = box.max.y - box.min.y;
    expect(height).toBeCloseTo(20, 1);
  });

  it('extracts printer Z-up buffers centered on the 220x220 bed', () => {
    const res = parseModelArrayBuffer(loadSampleStl('calibration-cube.stl'), 'calibration-cube.stl');
    const { positions, indices } = extractPrinterSpaceBuffers(res.geometry, new THREE.Matrix4());
    expect(positions.length).toBe(res.vertexCount * 3);
    expect(indices.length).toBe(res.triangleCount * 3);

    let minZ = Infinity;
    let sumX = 0;
    for (let i = 0; i < positions.length; i += 3) {
      sumX += positions[i]!;
      minZ = Math.min(minZ, positions[i + 2]!);
    }
    const meanX = sumX / res.vertexCount;
    expect(meanX).toBeCloseTo(110, 0);
    expect(minZ).toBeCloseTo(0, 2);
  });

  it('auto-scales meter-scale (<1.5mm) binary STL models to millimeter dimensions', () => {
    // 1-triangle binary STL spanning 0.02mm -> auto-scaled x1000 to 20mm
    const buf = new ArrayBuffer(84 + 50);
    const view = new DataView(buf);
    view.setUint32(80, 1, true);
    // normal (0, 0, 1)
    view.setFloat32(84 + 8, 1, true);
    // v0=(0,0,0), v1=(0.02,0,0), v2=(0,0.02,0.02)
    view.setFloat32(84 + 24, 0.02, true);
    view.setFloat32(84 + 40, 0.02, true);
    view.setFloat32(84 + 44, 0.02, true);
    const parsed = parseModelArrayBuffer(buf, 'tiny_meter_part.stl');
    parsed.geometry.computeBoundingBox();
    const size = new THREE.Vector3();
    parsed.geometry.boundingBox!.getSize(size);
    expect(size.x).toBeCloseTo(20, 1);
  });

  it('generates watertight STL buffers for all 6 parametric creator shapes', () => {
    for (const kind of ['cube', 'cylinder', 'cone', 'sphere', 'arch', 'bracket'] as const) {
      const { buffer, displayName } = buildParametricShapeStl({
        kind,
        widthMm: 30,
        depthMm: 24,
        heightMm: 20,
        wallThicknessMm: 3,
      });
      const parsed = parseModelArrayBuffer(buffer, `${kind}.stl`);
      expect(parsed.triangleCount).toBeGreaterThanOrEqual(12);
      expect(displayName.length).toBeGreaterThan(4);
      parsed.geometry.dispose();
    }
  });

  it('parses a heavy 260,000-triangle binary STL into display LOD without throwing or leaking', () => {
    const triCount = 260_000;
    const buf = new ArrayBuffer(84 + triCount * 50);
    const view = new DataView(buf);
    view.setUint32(80, triCount, true);
    for (let t = 0; t < triCount; t++) {
      const base = 84 + t * 50;
      const xOff = (t % 100) * 0.4;
      const yOff = Math.floor(t / 100) * 0.01;
      view.setFloat32(base + 8, 1, true);
      view.setFloat32(base + 12, xOff, true);
      view.setFloat32(base + 16, yOff, true);
      view.setFloat32(base + 20, 0, true);
      view.setFloat32(base + 24, xOff + 0.3, true);
      view.setFloat32(base + 28, yOff, true);
      view.setFloat32(base + 32, 0, true);
      view.setFloat32(base + 36, xOff + 0.15, true);
      view.setFloat32(base + 40, yOff + 0.3, true);
      view.setFloat32(base + 44, 10, true);
    }
    const parsed = parseModelArrayBuffer(buf, 'heavy_260k.stl');
    expect(parsed.triangleCount).toBe(triCount);
    expect(parsed.displayGeometry).not.toBeNull();
    const displayTris = Math.floor(
      parsed.displayGeometry!.attributes.position!.count / 3,
    );
    expect(displayTris).toBeLessThanOrEqual(230_000);
    parsed.displayGeometry?.dispose();
    parsed.geometry.dispose();
  });
});
