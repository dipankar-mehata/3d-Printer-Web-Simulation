import {
  FEATURE_CODE,
  POLYMER_PROFILES,
  PRINT_BOUNDS,
  SLA_MATERIALS,
  SLS_MATERIALS,
} from '../core/constants.js';
import {
  clamp,
  computeDeltaE,
  insetPolygon,
  pointInPolygon,
  polygonCentroid,
  polygonSignedArea,
  rdpSimplify,
} from '../core/math-utils.js';

let latestJobId = 0;

function isBinaryStl(buffer) {
  if (buffer.byteLength < 84) return false;
  const view = new DataView(buffer);
  const triCount = view.getUint32(80, true);
  return 84 + triCount * 50 === buffer.byteLength;
}

function parseStlBuffer(buffer) {
  if (isBinaryStl(buffer)) {
    const view = new DataView(buffer);
    const triCount = view.getUint32(80, true);
    const safeCount = Math.min(triCount, Math.floor((buffer.byteLength - 84) / 50));
    const positions = new Float32Array(safeCount * 9);
    let offset = 84;
    for (let i = 0; i < safeCount; i++) {
      const pOff = i * 9;
      offset += 12; // skip face normal
      for (let v = 0; v < 9; v++) {
        const val = view.getFloat32(offset, true);
        positions[pOff + v] = Number.isFinite(val) ? val : 0;
        offset += 4;
      }
      offset += 2; // attribute byte count
    }
    return { positions, triangleCount: safeCount };
  }

  const text = new TextDecoder('utf-8').decode(buffer);
  const verts = [];
  const regex = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    verts.push(Number.parseFloat(m[1]) || 0, Number.parseFloat(m[2]) || 0, Number.parseFloat(m[3]) || 0);
  }
  const triCount = Math.floor(verts.length / 9);
  const positions = new Float32Array(triCount * 9);
  for (let i = 0; i < triCount * 9; i++) positions[i] = verts[i];
  return { positions, triangleCount: triCount };
}

function computeBoundsAndOverhangs(positions, thresholdDeg) {
  const triCount = Math.floor(positions.length / 9);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  if (!Number.isFinite(minX)) {
    return {
      bounds: [0, 0, 0, 0, 0, 0],
      overhangRatio: 0,
      overhangPoints: [],
    };
  }

  const cosCrit = Math.cos((clamp(thresholdDeg, 15, 80) * Math.PI) / 180);
  let totalArea = 0;
  let overhangArea = 0;
  const overhangPoints = [];
  const sampleStep = Math.max(1, Math.floor(triCount / 4000));

  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ax = positions[o];
    const ay = positions[o + 1];
    const az = positions[o + 2];
    const bx = positions[o + 3];
    const by = positions[o + 4];
    const bz = positions[o + 5];
    const cx = positions[o + 6];
    const cy = positions[o + 7];
    const cz = positions[o + 8];

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const mag = Math.hypot(nx, ny, nz);
    if (mag < 1e-8) continue;
    const area = mag * 0.5;
    totalArea += area;

    const unitNz = nz / mag;
    const triMinZ = Math.min(az, bz, cz);
    const czMid = (az + bz + cz) / 3;
    // Strictly downward-facing overhang faces above 2 layers from build plate
    if (triMinZ > minZ + 0.4 && -unitNz > cosCrit) {
      overhangArea += area;
      if (t % sampleStep === 0 && overhangPoints.length < 320) {
        overhangPoints.push({
          x: (ax + bx + cx) / 3,
          y: (ay + by + cy) / 3,
          z: czMid,
          nx: nx / mag,
          ny: ny / mag,
          nz: unitNz,
        });
      }
    }
  }

  return {
    bounds: [minX, minY, minZ, maxX, maxY, maxZ],
    overhangRatio: totalArea > 0 ? overhangArea / totalArea : 0,
    overhangPoints,
  };
}

function quantKey(x, y) {
  return `${Math.round(x * 100)},${Math.round(y * 100)}`;
}

function chainSegmentsToLoops(segments) {
  if (segments.length === 0) return [];
  const adj = new Map();
  const addEdge = (k, idx) => {
    let arr = adj.get(k);
    if (!arr) {
      arr = [];
      adj.set(k, arr);
    }
    arr.push(idx);
  };

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    addEdge(quantKey(s[0], s[1]), i);
    addEdge(quantKey(s[2], s[3]), i);
  }

  const used = new Uint8Array(segments.length);
  const loops = [];

  for (let start = 0; start < segments.length; start++) {
    if (used[start]) continue;
    used[start] = 1;
    const s0 = segments[start];
    const pts = [
      [s0[0], s0[1]],
      [s0[2], s0[3]],
    ];
    let curKey = quantKey(s0[2], s0[3]);
    let safety = 0;
    while (safety++ < segments.length + 2) {
      const nextList = adj.get(curKey);
      if (!nextList) break;
      let picked = -1;
      for (let j = 0; j < nextList.length; j++) {
        const cand = nextList[j];
        if (!used[cand]) {
          picked = cand;
          break;
        }
      }
      if (picked === -1) break;
      used[picked] = 1;
      const seg = segments[picked];
      const kA = quantKey(seg[0], seg[1]);
      if (kA === curKey) {
        pts.push([seg[2], seg[3]]);
        curKey = quantKey(seg[2], seg[3]);
      } else {
        pts.push([seg[0], seg[1]]);
        curKey = kA;
      }
      if (curKey === quantKey(pts[0][0], pts[0][1])) break;
    }

    if (pts.length >= 4) {
      const simplified = rdpSimplify(pts, 0.045);
      if (simplified.length >= 3 && Math.abs(polygonSignedArea(simplified)) > 0.08) {
        loops.push(simplified);
      }
    }
  }
  return loops;
}

function intersectLineWithPolyEdges(yLocal, polyLocal) {
  const xs = [];
  const n = polyLocal.length;
  for (let i = 0; i < n; i++) {
    const a = polyLocal[i];
    const b = polyLocal[(i + 1) % n];
    if ((a[1] <= yLocal && b[1] > yLocal) || (b[1] <= yLocal && a[1] > yLocal)) {
      const t = (yLocal - a[1]) / (b[1] - a[1] + 1e-12);
      xs.push(a[0] + t * (b[0] - a[0]));
    }
  }
  xs.sort((a, b) => a - b);
  const runs = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > 0.12) runs.push([xs[i], xs[i + 1]]);
  }
  return runs;
}

function clipSegmentToPolys(x0, y0, x1, y1, polys) {
  const steps = Math.max(2, Math.min(20, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 1.4)));
  const out = [];
  let inRun = false;
  let rx = 0;
  let ry = 0;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t;
    let inside = false;
    for (let p = 0; p < polys.length; p++) {
      if (pointInPolygon(px, py, polys[p])) {
        inside = !inside;
      }
    }
    if (inside && !inRun) {
      inRun = true;
      rx = px;
      ry = py;
    } else if (!inside && inRun) {
      inRun = false;
      if (Math.hypot(px - rx, py - ry) > 0.15) {
        out.push([rx, ry, px, py]);
      }
    }
  }
  if (inRun && Math.hypot(x1 - rx, y1 - ry) > 0.15) {
    out.push([rx, ry, x1, y1]);
  }
  return out;
}

function generateInfillForLayer(innerPolys, cx, cy, zMm, layerIdx, params) {
  const densityPct = clamp(params.infillDensityPercent, 0, 100);
  if (densityPct <= 0 || innerPolys.length === 0) return [];

  const rho = densityPct / 100;
  const w = Math.max(0.2, params.lineWidthMm);
  const angleDeg = clamp(params.infillAngleDeg ?? 45, 0, 180);
  const segs = [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of innerPolys) {
    for (const pt of poly) {
      if (pt[0] < minX) minX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] > maxY) maxY = pt[1];
    }
  }
  const radius = Math.max(2, Math.hypot(maxX - minX, maxY - minY) * 0.52);

  const emitHatchSet = (spacing, deg) => {
    const rad = (deg * Math.PI) / 180;
    const cosN = Math.cos(-rad);
    const sinN = Math.sin(-rad);
    const cosP = Math.cos(rad);
    const sinP = Math.sin(rad);

    const localPolys = innerPolys.map((poly) =>
      poly.map((p) => {
        const dx = p[0] - cx;
        const dy = p[1] - cy;
        return [dx * cosN - dy * sinN, dx * sinN + dy * cosN];
      }),
    );

    const maxLines = Math.min(260, Math.ceil((radius * 2) / spacing));
    const effSpacing = Math.max(spacing, (radius * 2) / Math.max(1, maxLines));

    for (let y = -radius; y <= radius; y += effSpacing) {
      const intervals = [];
      for (let lp = 0; lp < localPolys.length; lp++) {
        const runs = intersectLineWithPolyEdges(y, localPolys[lp]);
        for (const r of runs) intervals.push(r);
      }
      if (intervals.length === 0) continue;
      // Merge overlapping / collinear intervals (also handles holes via even-odd sort)
      intervals.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < intervals.length; i++) {
        const x0 = intervals[i][0];
        const x1 = intervals[i][1];
        if (x1 - x0 < 0.14) continue;
        const wx0 = cx + x0 * cosP - y * sinP;
        const wy0 = cy + x0 * sinP + y * cosP;
        const wx1 = cx + x1 * cosP - y * sinP;
        const wy1 = cy + x1 * sinP + y * cosP;
        segs.push([wx0, wy0, wx1, wy1]);
      }
    }
  };

  if (densityPct >= 99.5) {
    // 100% solid fill with merged collinear scanline runs alternating +90° per layer
    emitHatchSet(w, angleDeg + (layerIdx % 2 === 1 ? 90 : 0));
    return segs;
  }

  const pattern = params.infillPattern || 'grid';
  if (pattern === 'grid') {
    const sGrid = Math.max(w * 1.05, (2 * w) / rho);
    emitHatchSet(sGrid, angleDeg);
    emitHatchSet(sGrid, angleDeg + 90);
    return segs;
  }

  if (pattern === 'honeycomb') {
    const denom = Math.max(1e-4, 1 - Math.sqrt(1 - Math.min(0.99, rho)));
    const apothem = Math.max(w * 1.05, w / denom);
    const cellR = (apothem * 2) / Math.sqrt(3);
    const safeR = Math.max(w * 1.2, cellR);
    const dx = safeR * 1.5;
    const dy = safeR * Math.sqrt(3);
    const cols = Math.min(28, Math.ceil((radius * 1.6) / dx));
    const rows = Math.min(28, Math.ceil((radius * 1.6) / dy));
    const rad = (angleDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    for (let col = -cols; col <= cols; col++) {
      for (let row = -rows; row <= rows; row++) {
        const lx = col * dx;
        const ly = row * dy + (Math.abs(col) % 2 === 1 ? dy * 0.5 : 0);
        if (lx * lx + ly * ly > (radius + safeR) * (radius + safeR)) continue;
        for (let k = 0; k < 3; k++) {
          const t0 = (k * Math.PI) / 3;
          const t1 = ((k + 1) * Math.PI) / 3;
          const hx0 = lx + safeR * Math.cos(t0);
          const hy0 = ly + safeR * Math.sin(t0);
          const hx1 = lx + safeR * Math.cos(t1);
          const hy1 = ly + safeR * Math.sin(t1);
          const wx0 = cx + hx0 * cosA - hy0 * sinA;
          const wy0 = cy + hx0 * sinA + hy0 * cosA;
          const wx1 = cx + hx1 * cosA - hy1 * sinA;
          const wy1 = cy + hx1 * sinA + hy1 * cosA;
          const clipped = clipSegmentToPolys(wx0, wy0, wx1, wy1, innerPolys);
          for (const c of clipped) segs.push(c);
        }
      }
    }
    return segs;
  }

  // Gyroid sinusoidal wave infill rotated by angle & Z-phase-shifted
  const wavelength = Math.max(2.2 * w, (Math.PI * w) / rho);
  const spacing = Math.max(w * 1.05, wavelength * 0.5);
  const effAngle = angleDeg + (layerIdx % 2 === 1 ? 90 : 0);
  const rad = (effAngle * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const zPhase = (zMm / wavelength) * Math.PI * 2;
  const amp = spacing * 0.34;
  const lineCount = Math.min(48, Math.ceil((radius * 2) / spacing));
  const effS = Math.max(spacing, (radius * 2) / Math.max(1, lineCount));
  const stepX = Math.max(1.2, wavelength / 10);

  for (let y = -radius; y <= radius; y += effS) {
    let prevWx = 0;
    let prevWy = 0;
    let hasPrev = false;
    for (let x = -radius; x <= radius; x += stepX) {
      const ly = y + amp * Math.sin((x / wavelength) * Math.PI * 2 + zPhase);
      const wx = cx + x * cosA - ly * sinA;
      const wy = cy + x * sinA + ly * cosA;
      if (hasPrev) {
        const clipped = clipSegmentToPolys(prevWx, prevWy, wx, wy, innerPolys);
        for (const c of clipped) segs.push(c);
      }
      prevWx = wx;
      prevWy = wy;
      hasPrev = true;
    }
  }
  return segs;
}

function isPointInsideLoops(x, y, loops) {
  if (!loops || loops.length === 0) return false;
  let inside = false;
  for (let i = 0; i < loops.length; i++) {
    if (pointInPolygon(x, y, loops[i])) inside = !inside;
  }
  return inside;
}

function isPointClearOfLoops(x, y, loops, clearanceMm = 0.45) {
  if (!loops || loops.length === 0) return true;
  if (isPointInsideLoops(x, y, loops)) return false;
  if (isPointInsideLoops(x + clearanceMm, y, loops)) return false;
  if (isPointInsideLoops(x - clearanceMm, y, loops)) return false;
  if (isPointInsideLoops(x, y + clearanceMm, loops)) return false;
  if (isPointInsideLoops(x, y - clearanceMm, loops)) return false;
  return true;
}

function buildSupportStructures(overhangPoints, loopsPerLayer, bounds, layerHeightMm, params) {
  if (!params.supportsEnabled) {
    return { treeBranches: [], layerSupports: new Map(), easeScore: 100 };
  }
  const [minX, minY, minZ, maxX, maxY] = bounds;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const totalLayers = loopsPerLayer.length;
  const density = clamp(params.supportDensityPercent ?? 20, 5, 60);
  const minSpacing = clamp(12 - density * 0.14, 3.2, 10);
  const invCell = 1 / minSpacing;
  const clearanceMm = 0.45;
  const zGap = clamp(params.supportZGapMm ?? 0.2, 0.08, 0.45);
  const style = params.supportStyle || 'tree';
  const useInterface = Boolean(params.supportInterfaceEnabled);

  // Merge strictly unsupported overhang faces + detected floating islands
  const candidates = [];
  for (const pt of overhangPoints) {
    const zRel = pt.z - minZ;
    if (zRel <= layerHeightMm * 2.0) continue;
    const kTip = clamp(Math.floor(zRel / layerHeightMm), 0, totalLayers - 1);
    // Reject if lower slice directly beneath supports this point
    if (kTip >= 1 && isPointInsideLoops(pt.x, pt.y, loopsPerLayer[kTip - 1])) continue;
    if (kTip >= 2 && isPointInsideLoops(pt.x, pt.y, loopsPerLayer[kTip - 2])) continue;
    candidates.push({ x: pt.x, y: pt.y, z: zRel });
  }
  // Floating island detection: loop centroids with no support in layer k - 1
  for (let k = 2; k < totalLayers; k++) {
    const loops = loopsPerLayer[k];
    const below = loopsPerLayer[k - 1];
    for (let li = 0; li < loops.length; li++) {
      const c = polygonCentroid(loops[li]);
      if (!isPointInsideLoops(c[0], c[1], below)) {
        candidates.push({ x: c[0], y: c[1], z: (k + 0.5) * layerHeightMm });
      }
    }
  }

  const picked = [];
  const hash = new Set();
  for (const pt of candidates) {
    const key = `${Math.round(pt.x * invCell)},${Math.round(pt.y * invCell)},${Math.round(pt.z / 3)}`;
    if (!hash.has(key)) {
      hash.add(key);
      picked.push(pt);
    }
    if (picked.length >= 90) break;
  }

  const treeBranches = [];
  const layerSupports = new Map();
  const addLayerSeg = (layerIdx, x0, y0, x1, y1, z) => {
    let arr = layerSupports.get(layerIdx);
    if (!arr) {
      arr = [];
      layerSupports.set(layerIdx, arr);
    }
    arr.push([x0, y0, x1, y1, z]);
  };

  for (const tip of picked) {
    const topZ = Math.max(layerHeightMm, tip.z - zGap);
    const numSupLayers = Math.max(1, Math.floor(topZ / layerHeightMm));
    const dx = tip.x - cx;
    const dy = tip.y - cy;
    const baseAngle = Math.atan2(dy, dx);

    if (style === 'tree') {
      // Try 8 outward steering directions (preferring away from centroid) for a collision-free corridor
      let bestRootX = tip.x;
      let bestRootY = tip.y;
      let foundClear = false;
      const flareDist = Math.min(topZ * 0.42, 14) + clearanceMm;
      for (let aIdx = 0; aIdx < 8; aIdx++) {
        const ang = baseAngle + aIdx * (Math.PI / 4);
        const rx = tip.x + Math.cos(ang) * flareDist;
        const ry = tip.y + Math.sin(ang) * flareDist;
        let ok = true;
        // Sample descent against dilated per-layer occupancy
        for (let step = 0; step < 6; step++) {
          const frac = step / 5;
          const sx = rx + (tip.x - rx) * frac;
          const sy = ry + (tip.y - ry) * frac;
          const sz = topZ * frac;
          const lk = clamp(Math.floor(sz / layerHeightMm), 0, totalLayers - 1);
          if (frac < 0.85 && !isPointClearOfLoops(sx, sy, loopsPerLayer[lk], clearanceMm)) {
            ok = false;
            break;
          }
        }
        if (ok) {
          bestRootX = rx;
          bestRootY = ry;
          foundClear = true;
          break;
        }
      }
      if (!foundClear) continue;
      const midZ = topZ * 0.45;
      const midX = bestRootX + (tip.x - bestRootX) * 0.45;
      const midY = bestRootY + (tip.y - bestRootY) * 0.45;
      treeBranches.push([bestRootX, bestRootY, 0, midX, midY, midZ, 1.35, 0.85]);
      treeBranches.push([midX, midY, midZ, tip.x, tip.y, topZ, 0.85, 0.45]);

      for (let k = 0; k < numSupLayers; k++) {
        const z = (k + 0.5) * layerHeightMm;
        const frac = clamp(z / Math.max(0.01, topZ), 0, 1);
        const sx = bestRootX + (tip.x - bestRootX) * frac;
        const sy = bestRootY + (tip.y - bestRootY) * frac;
        if (k < numSupLayers - 1 && !isPointClearOfLoops(sx, sy, loopsPerLayer[k], 0.35)) continue;
        const pad = k === 0 ? 1.8 : 0.65;
        addLayerSeg(k, sx - pad, sy, sx + pad, sy, z);
        if (useInterface && k >= numSupLayers - 2) {
          addLayerSeg(k, sx, sy - 1.2, sx, sy + 1.2, z);
        }
      }
    } else {
      // Standard Linear pillar strictly vertical, stopping at bed or lower model floor with zGap clearance
      let baseZ = 0;
      let startK = 0;
      for (let k = numSupLayers - 2; k >= 0; k--) {
        if (isPointInsideLoops(tip.x, tip.y, loopsPerLayer[k])) {
          baseZ = (k + 1) * layerHeightMm + zGap;
          startK = k + 2;
          break;
        }
      }
      if (topZ - baseZ < layerHeightMm) continue;
      treeBranches.push([tip.x, tip.y, baseZ, tip.x, tip.y, topZ, 0.78, 0.78]);
      for (let k = startK; k < numSupLayers; k++) {
        const z = (k + 0.5) * layerHeightMm;
        if (isPointInsideLoops(tip.x, tip.y, loopsPerLayer[k])) continue;
        const pad = k === startK ? 1.4 : 0.7;
        addLayerSeg(k, tip.x - pad, tip.y, tip.x + pad, tip.y, z);
        if (useInterface && k >= numSupLayers - 2) {
          addLayerSeg(k, tip.x, tip.y - 1.2, tip.x, tip.y + 1.2, z);
        }
      }
    }
  }

  // Compute ease-of-removal score from Z-gap, style, density, and interface layer
  const easeScore = clamp(
    Math.round(58 + (zGap - 0.1) * 90 + (style === 'tree' ? 14 : 0) + (useInterface ? 10 : 0) - Math.max(0, density - 20) * 0.6),
    20,
    99,
  );
  return { treeBranches, layerSupports, easeScore };
}

function sliceMesh(positions, params, processType, jobId) {
  const safeLimit = PRINT_BOUNDS[processType] || PRINT_BOUNDS.fdm;
  const { bounds, overhangRatio, overhangPoints } = computeBoundsAndOverhangs(
    positions,
    params.overhangThresholdDeg ?? 45,
  );
  const [minX, minY, minZ, maxX, maxY, maxZ] = bounds;
  const modelH = Math.max(0.2, maxZ - minZ);
  const h = clamp(params.layerHeightMm || 0.2, 0.05, 0.4);
  const w = clamp(params.lineWidthMm || 0.44, 0.2, 0.8);
  const totalLayers = Math.max(1, Math.min(2500, Math.ceil(modelH / h)));
  const triCount = Math.floor(positions.length / 9);

  // O(N+K) Z-interval sweep-line bucketing
  const buckets = Array.from({ length: totalLayers }, () => []);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const tMinZ = Math.min(positions[o + 2], positions[o + 5], positions[o + 8]) - minZ;
    const tMaxZ = Math.max(positions[o + 2], positions[o + 5], positions[o + 8]) - minZ;
    const k0 = Math.max(0, Math.floor(tMinZ / h));
    const k1 = Math.min(totalLayers - 1, Math.ceil(tMaxZ / h));
    for (let k = k0; k <= k1; k++) {
      if (k === k0 || k <= k1) buckets[k].push(t);
    }
  }

  // Pre-slice all layer polygon loops once so support generation uses exact 2D occupancy/clearance
  const loopsPerLayer = new Array(totalLayers);
  for (let k = 0; k < totalLayers; k++) {
    if (jobId !== latestJobId) return null;
    const zWorld = minZ + (k + 0.5) * h;
    const triList = buckets[k];
    const rawSegs = [];
    for (let i = 0; i < triList.length; i++) {
      const t = triList[i];
      const o = t * 9;
      const v0 = [positions[o], positions[o + 1], positions[o + 2]];
      const v1 = [positions[o + 3], positions[o + 4], positions[o + 5]];
      const v2 = [positions[o + 6], positions[o + 7], positions[o + 8]];
      const edges = [[v0, v1], [v1, v2], [v2, v0]];
      const hits = [];
      for (const e of edges) {
        const za = e[0][2];
        const zb = e[1][2];
        if ((za <= zWorld && zb > zWorld) || (zb <= zWorld && za > zWorld)) {
          const frac = (zWorld - za) / (zb - za + 1e-12);
          hits.push([e[0][0] + frac * (e[1][0] - e[0][0]), e[0][1] + frac * (e[1][1] - e[0][1])]);
        }
      }
      if (hits.length >= 2) rawSegs.push([hits[0][0], hits[0][1], hits[1][0], hits[1][1]]);
    }
    loopsPerLayer[k] = chainSegmentsToLoops(rawSegs);
  }

  const supportData = buildSupportStructures(overhangPoints, loopsPerLayer, bounds, h, params);
  const supportsNeeded = processType !== 'sls' && overhangRatio > 0.04;

  const segments = [];
  const layerStartSegment = new Int32Array(totalLayers).fill(-1);
  const layerEndSegment = new Int32Array(totalLayers).fill(-1);
  const gcodeLines = [
    `; 3D Printing Virtual Lab (Pure JS Slicer) - ${processType.toUpperCase()}`,
    'G90',
    'M82',
  ];
  if (processType === 'fdm') {
    gcodeLines.push(`M140 S${params.bedTempC}`, `M104 S${params.nozzleTempC}`, 'G28');
    gcodeLines.push(`M190 S${params.bedTempC}`, `M109 S${params.nozzleTempC}`, 'G92 E0');
    gcodeLines.push(';TYPE:PRIME');
    gcodeLines.push('G0 X8.0 Y14.0 Z0.30 F3600');
    gcodeLines.push('G1 X8.0 Y120.0 Z0.28 E6.5 F1500');
    gcodeLines.push('G92 E0');
  }

  let eCum = 0;
  let totalDist = 0;
  let estDurationSec = 0;
  const cxModel = (minX + maxX) * 0.5;
  const cyModel = (minY + maxY) * 0.5;
  const wallCount = clamp(Math.round(params.wallCount || 2), 1, 6);
  const speedPrint = clamp(params.printSpeedMmS || 60, 15, 220);
  const speedFirst = clamp(params.firstLayerSpeedMmS || 25, 10, 60);

  const pushSeg = (x0, y0, x1, y1, z, feat, layerIdx, speedMmS) => {
    if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) {
      return;
    }
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.08) return;
    const dE = computeDeltaE(len, w, h, 1.75);
    eCum += dE;
    totalDist += len;
    estDurationSec += len / Math.max(5, speedMmS);
    const idx = segments.length;
    if (layerStartSegment[layerIdx] === -1) layerStartSegment[layerIdx] = idx;
    layerEndSegment[layerIdx] = idx;
    segments.push({
      x0,
      y0,
      z0: z,
      x1,
      y1,
      z1: z,
      widthMm: w,
      heightMm: h,
      featureType: feat,
      layerIdx,
      eCum,
      isSupportOrAdhesion: feat === FEATURE_CODE.SUPPORT || feat === FEATURE_CODE.PRIME,
    });
    if (gcodeLines.length < 180000) {
      gcodeLines.push(
        `G1 X${x1.toFixed(2)} Y${y1.toFixed(2)} Z${z.toFixed(2)} E${eCum.toFixed(4)} F${Math.round(speedMmS * 60)}`,
      );
    }
  };

  for (let k = 0; k < totalLayers; k++) {
    if (jobId !== latestJobId) return null;
    const zRel = (k + 0.5) * h;
    const layerSpeed = k === 0 ? speedFirst : speedPrint;
    const loops = loopsPerLayer[k];
    if (gcodeLines.length < 180000) gcodeLines.push(`;LAYER:${k}`);

    // Support segments first so they stay anchored layer-by-layer
    const supArr = supportData.layerSupports.get(k);
    if (supArr && supArr.length > 0) {
      if (gcodeLines.length < 180000) gcodeLines.push(';TYPE:SUPPORT');
      for (const s of supArr) {
        pushSeg(s[0], s[1], s[2], s[3], zRel, FEATURE_CODE.SUPPORT, k, layerSpeed);
      }
    }

    // Perimeter walls (outer + inner offsets)
    let innerPolys = loops;
    for (let wi = 0; wi < wallCount; wi++) {
      const feat = wi === 0 ? FEATURE_CODE.WALL_OUTER : FEATURE_CODE.WALL_INNER;
      if (gcodeLines.length < 180000) {
        gcodeLines.push(wi === 0 ? ';TYPE:WALL-OUTER' : ';TYPE:WALL-INNER');
      }
      const nextInner = [];
      for (const loop of loops) {
        const poly = wi === 0 ? loop : insetPolygon(loop, wi * w);
        if (poly.length < 3) continue;
        if (wi === wallCount - 1) innerPolys = [...nextInner, poly];
        nextInner.push(poly);
        for (let p = 0; p < poly.length; p++) {
          const a = poly[p];
          const b = poly[(p + 1) % poly.length];
          pushSeg(a[0], a[1], b[0], b[1], zRel, feat, k, wi === 0 ? layerSpeed * 0.85 : layerSpeed);
        }
      }
      innerPolys = nextInner;
    }

    // Top / Bottom solid layers vs interior infill
    const isSkin = k < (params.topBottomLayers ?? 3) || k >= totalLayers - (params.topBottomLayers ?? 3);
    const layerParams = isSkin ? { ...params, infillDensityPercent: 100 } : params;
    const infillCenter = innerPolys.length > 0 ? polygonCentroid(innerPolys[0]) : [cxModel, cyModel];
    const infillSegs = generateInfillForLayer(
      innerPolys,
      infillCenter[0],
      infillCenter[1],
      zRel,
      k,
      layerParams,
    );
    if (infillSegs.length > 0) {
      if (gcodeLines.length < 180000) gcodeLines.push(';TYPE:FILL');
      for (const s of infillSegs) {
        pushSeg(s[0], s[1], s[2], s[3], zRel, FEATURE_CODE.INFILL, k, layerSpeed * 1.15);
      }
    }

    estDurationSec += 0.85; // layer change Z-index time

    if (k % Math.max(1, Math.floor(totalLayers / 12)) === 0 || k === totalLayers - 1) {
      self.postMessage({
        type: 'SLICE_PROGRESS',
        jobId,
        progress: (k + 1) / totalLayers,
        layer: k + 1,
        totalLayers,
      });
    }
  }

  // Build monotonic prefix arrays for O(1) deterministic forward/backward scrubbing
  const segLen = segments.length;
  const partCountAtSeg = new Uint32Array(segLen);
  const supportCountAtSeg = new Uint32Array(segLen);
  let partTotal = 0;
  let supportTotal = 0;
  let actualSupportTotal = 0;
  for (let i = 0; i < segLen; i++) {
    const s = segments[i];
    if (s.isSupportOrAdhesion) {
      supportTotal += 1;
      if (s.featureType === FEATURE_CODE.SUPPORT) actualSupportTotal += 1;
    } else {
      partTotal += 1;
    }
    partCountAtSeg[i] = partTotal;
    supportCountAtSeg[i] = supportTotal;
  }

  let lastValid = 0;
  for (let l = 0; l < totalLayers; l++) {
    if (layerStartSegment[l] === -1) {
      layerStartSegment[l] = lastValid;
      layerEndSegment[l] = lastValid;
    } else {
      lastValid = layerEndSegment[l];
    }
  }

  const filAreaMm2 = Math.PI * 0.875 * 0.875;
  const density =
    processType === 'sls'
      ? (SLS_MATERIALS.PA12?.densityGPerCm3 ?? 1.01)
      : processType === 'sla'
        ? (SLA_MATERIALS.STANDARD?.densityGPerCm3 ?? 1.14)
        : (POLYMER_PROFILES[params.polymer]?.densityGPerCm3 ?? 1.24);
  const estGrams = ((eCum * filAreaMm2) / 1000) * density;

  gcodeLines.push('M104 S0', 'M140 S0', 'M84');

  const inBounds =
    minX >= -0.5 &&
    minY >= -0.5 &&
    minZ >= -0.5 &&
    maxX <= safeLimit.widthMm + 0.5 &&
    maxY <= safeLimit.depthMm + 0.5 &&
    maxZ <= safeLimit.heightMm + 0.5;

  return {
    totalLayers,
    segments,
    layerStartSegment,
    layerEndSegment,
    partCountAtSeg,
    supportCountAtSeg,
    totalPartBeads: partTotal,
    totalSupportBeads: supportTotal,
    totalActualSupportBeads: actualSupportTotal,
    treeBranches: supportData.treeBranches,
    estimatedDurationSec: Math.round(estDurationSec + totalDist * 0.002),
    estimatedFilamentMm: Math.round(eCum),
    estimatedFilamentGrams: Math.round(estGrams * 10) / 10,
    overhangRatio,
    supportAnalysis: {
      needsSupports: supportsNeeded,
      overhangCount: overhangPoints.length,
      easeScore: supportData.easeScore,
    },
    boundsMm: bounds,
    inBounds,
    gcode: gcodeLines.join('\n'),
  };
}

self.onmessage = (event) => {
  const msg = event.data;
  try {
    if (msg.type === 'PARSE_STL') {
      const parsed = parseStlBuffer(msg.buffer);
      self.postMessage(
        {
          type: 'PARSE_STL_DONE',
          requestId: msg.requestId,
          positions: parsed.positions,
          triangleCount: parsed.triangleCount,
        },
        [parsed.positions.buffer],
      );
      return;
    }

    if (msg.type === 'ABORT') {
      latestJobId = Math.max(latestJobId, (msg.jobId || 0) + 1);
      return;
    }

    if (msg.type === 'SLICE_START') {
      const jobId = msg.jobId || ++latestJobId;
      latestJobId = Math.max(latestJobId, jobId);
      const plan = sliceMesh(msg.positions, msg.params, msg.processType || 'fdm', jobId);
      if (!plan || jobId !== latestJobId) return;
      self.postMessage({
        type: 'SLICE_DONE',
        jobId,
        signature: msg.signature,
        plan,
      });
    }
  } catch (err) {
    self.postMessage({
      type: 'SLICE_ERROR',
      jobId: msg.jobId || 0,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
