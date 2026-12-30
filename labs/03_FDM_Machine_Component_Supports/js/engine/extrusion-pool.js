import * as THREE from 'three';
import { FEATURE_CODE, FILAMENT_FINISH_HEX } from '../core/constants.js';
import { clamp } from '../core/math-utils.js';

const BEADS_PER_SLAB = 12288;
const MAX_SLABS = 64;
const VERTS_PER_BEAD = 12; // 6-sided flat-bottomed stadium thermoplastic bead × 2 ends
const FULL_IDX_PER_BEAD = 60;
const PRISM_INDICES = [
  0, 7, 6, 0, 1, 7,
  1, 8, 7, 1, 2, 8,
  2, 9, 8, 2, 3, 9,
  3, 10, 9, 3, 4, 10,
  4, 11, 10, 4, 5, 11,
  5, 6, 11, 5, 0, 6,
  0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 5, 4,
  6, 7, 8, 6, 8, 9, 6, 9, 10, 6, 10, 11,
];

export class ExtrusionPool {
  constructor(bedWidthMm = 220, bedDepthMm = 220, role = 'part') {
    this.bedWidthMm = bedWidthMm;
    this.bedDepthMm = bedDepthMm;
    this.role = role;
    this.root = new THREE.Group();
    this.root.name = role === 'support' ? 'SupportExtrusionPool' : 'PartExtrusionPool';
    this.slabs = [];
    this.countAtSeg = new Uint32Array(0);
    this.totalBeads = 0;

    this.material = new THREE.MeshStandardMaterial({
      color: role === 'support' ? 0xbec5d0 : FILAMENT_FINISH_HEX['off-white'],
      roughness: 0.42,
      metalness: 0.06,
      vertexColors: true,
    });
  }

  setSurfaceProfile(processType, opts = {}) {
    if (processType === 'sls') {
      this.material.color.setHex(0xc8cfd8);
      this.material.metalness = 0.72;
      this.material.roughness = 0.34;
    } else if (processType === 'sla') {
      this.material.color.setHex(opts.cured ? 0xf3f2ed : 0xa5b4fc);
      this.material.metalness = 0.08;
      this.material.roughness = opts.cured ? 0.14 : 0.28;
    } else {
      const hex = FILAMENT_FINISH_HEX[opts.finish || 'off-white'] ?? 0xf3f2ed;
      this.material.color.setHex(hex);
      this.material.metalness = 0.05;
      const h = opts.layerHeightMm || 0.2;
      // Low layer heights look silky-smooth; tall layer heights look distinctly ridged/matte
      this.material.roughness = clamp(0.26 + h * 0.92, 0.3, 0.62);
    }
  }

  clear() {
    for (const slab of this.slabs) {
      this.root.remove(slab.mesh);
      slab.geometry.dispose();
    }
    this.slabs = [];
    this.countAtSeg = new Uint32Array(0);
    this.totalBeads = 0;
  }

  createSlab(capacity) {
    const positions = new Float32Array(capacity * VERTS_PER_BEAD * 3);
    const normals = new Float32Array(capacity * VERTS_PER_BEAD * 3);
    const colors = new Float32Array(capacity * VERTS_PER_BEAD * 3);
    const indices = new Uint32Array(capacity * FULL_IDX_PER_BEAD);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.setDrawRange(0, 0);

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    this.root.add(mesh);
    const slab = { capacity, mesh, geometry: geo, positions, normals, colors, indices, count: 0 };
    this.slabs.push(slab);
    return slab;
  }

  writeBead(slab, localIdx, s, hw, hd) {
    const x0 = s.x0 - hw;
    const y0 = s.z0 + 0.02;
    const z0 = hd - s.y0;
    const x1 = s.x1 - hw;
    const y1 = s.z1 + 0.02;
    const z1 = hd - s.y1;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    // Unit lateral right vector (perpendicular to bead direction in XZ bed plane)
    const rx = -dz / len;
    const rz = dx / len;
    const rw = s.widthMm * 0.5;
    // Slightly fuller bead height for higher layerHeight so horizontal ridges read clearly
    const rh = Math.max(0.032, s.heightMm * 0.48);

    // Flat-bottomed, squished stadium thermoplastic extrusion track (NOT a circular tube/donut)
    const profX = [-0.96, 0.96, 1.0, 0.84, -0.84, -1.0];
    const profY = [-0.95, -0.95, 0.1, 0.95, 0.95, 0.1];
    const normX = [-0.4, 0.4, 1.0, 0.45, -0.45, -1.0];
    const normY = [-0.92, -0.92, 0.0, 0.89, 0.89, 0.0];

    // Layer-height-driven seam contrast:
    // 0.08 mm -> minimal seam (0.91), 0.20 mm -> balanced (0.80), 0.36 mm -> pronounced ridge (0.64)
    const seamContrast = clamp(0.98 - (s.heightMm - 0.04) * 1.05, 0.62, 0.94);
    const crownBase = s.featureType === FEATURE_CODE.INFILL ? 0.78 : s.featureType === FEATURE_CODE.SUPPORT ? 0.84 : 1.0;
    const sideBase = crownBase * (0.5 + 0.5 * seamContrast);
    const creaseBase = crownBase * seamContrast;
    const vLuma = [creaseBase, creaseBase, sideBase, crownBase, crownBase, sideBase];

    const vBase = localIdx * VERTS_PER_BEAD;
    const p = slab.positions;
    const n = slab.normals;
    const c = slab.colors;

    for (let end = 0; end < 2; end++) {
      const bx = end === 0 ? x0 : x1;
      const by = end === 0 ? y0 : y1;
      const bz = end === 0 ? z0 : z1;
      for (let k = 0; k < 6; k++) {
        const o = (vBase + end * 6 + k) * 3;
        const lx = profX[k] * rw;
        const ly = profY[k] * rh;
        p[o] = bx + rx * lx;
        p[o + 1] = by + ly;
        p[o + 2] = bz + rz * lx;
        n[o] = rx * normX[k];
        n[o + 1] = normY[k];
        n[o + 2] = rz * normX[k];
        const luma = vLuma[k];
        c[o] = luma;
        c[o + 1] = luma;
        c[o + 2] = luma;
      }
    }

    const iBase = localIdx * FULL_IDX_PER_BEAD;
    const idx = slab.indices;
    for (let k = 0; k < FULL_IDX_PER_BEAD; k++) {
      idx[iBase + k] = vBase + PRISM_INDICES[k];
    }
  }

  loadPlan(plan, bedWidthMm, bedDepthMm) {
    this.clear();
    this.bedWidthMm = bedWidthMm;
    this.bedDepthMm = bedDepthMm;
    if (!plan || !plan.segments || plan.segments.length === 0) return;
    const segs = plan.segments;
    const hw = bedWidthMm * 0.5;
    const hd = bedDepthMm * 0.5;
    this.countAtSeg = new Uint32Array(segs.length);

    let running = 0;
    const filtered = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const match = this.role === 'support' ? s.isSupportOrAdhesion : !s.isSupportOrAdhesion;
      if (match) {
        filtered.push(s);
        running++;
      }
      this.countAtSeg[i] = running;
    }

    let rem = filtered.length;
    while (rem > 0 && this.slabs.length < MAX_SLABS) {
      const cap = Math.min(BEADS_PER_SLAB, rem);
      this.createSlab(cap);
      rem -= cap;
    }

    let sIdx = 0;
    let localIdx = 0;
    for (let i = 0; i < filtered.length; i++) {
      const slab = this.slabs[sIdx];
      if (!slab) break;
      this.writeBead(slab, localIdx, filtered[i], hw, hd);
      localIdx++;
      slab.count = localIdx;
      if (localIdx >= slab.capacity) {
        sIdx++;
        localIdx = 0;
      }
    }

    for (const slab of this.slabs) {
      slab.geometry.attributes.position.needsUpdate = true;
      slab.geometry.attributes.normal.needsUpdate = true;
      slab.geometry.attributes.color.needsUpdate = true;
      slab.geometry.index.needsUpdate = true;
      slab.geometry.setDrawRange(0, 0);
    }
    this.totalBeads = filtered.length;
  }

  revealUpToSeg(segCount) {
    if (this.countAtSeg.length === 0) return;
    const clampedIdx = clamp(Math.floor(segCount) - 1, -1, this.countAtSeg.length - 1);
    const targetBeads = clampedIdx < 0 ? 0 : this.countAtSeg[clampedIdx];
    let left = targetBeads;
    for (const slab of this.slabs) {
      const show = Math.max(0, Math.min(slab.count, left));
      slab.geometry.setDrawRange(0, show * FULL_IDX_PER_BEAD);
      left -= show;
    }
  }

  dispose() {
    this.clear();
    this.material.dispose();
  }
}
