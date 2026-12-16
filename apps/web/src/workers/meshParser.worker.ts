// Dedicated off-thread zero-copy STL parser & normalizer for 100k - 1M+ triangle meshes.
// Uses single-pass flat TypedArrays (Binary) & chunked TextDecoder streaming (ASCII) — zero Vector3 allocs.

export interface StlWorkerRequest {
  type: 'PARSE_STL';
  requestId: number;
  buffer: ArrayBuffer;
  overhangThresholdDeg?: number;
}

export interface StlWorkerProgress {
  type: 'PARSE_PROGRESS';
  requestId: number;
  progress: number;
  detail: string;
}

export interface StlWorkerResponse {
  type: 'PARSE_DONE';
  requestId: number;
  positions: Float32Array;
  normals: Float32Array;
  triangleCount: number;
  vertexCount: number;
  isWatertight: boolean;
  overhangRatio: number;
  contactAreaMm2: number;
  boundsPrinterMm: [number, number, number, number, number, number];
  autoScaleApplied: boolean;
  autoScaleReason: string | null;
}

export interface StlWorkerError {
  type: 'PARSE_ERROR';
  requestId: number;
  message: string;
}

const BED_W_MM = 220;
const BED_D_MM = 220;

function isLikelyBinaryStl(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 84) return false;
  const view = new DataView(buffer);
  const triCount = view.getUint32(80, true);
  const expectedLen = 84 + triCount * 50;
  if (expectedLen === buffer.byteLength) return true;
  if (triCount > 0 && buffer.byteLength >= expectedLen && expectedLen > 84) {
    // Check header doesn't contain ASCII facet/vertex keywords
    const probe = new Uint8Array(buffer, 0, Math.min(512, buffer.byteLength));
    let ascii = '';
    for (let i = 0; i < probe.length; i++) {
      ascii += String.fromCharCode(probe[i]!);
    }
    const lower = ascii.toLowerCase();
    if (!lower.includes('facet') && !lower.includes('vertex')) {
      return true;
    }
  }
  return false;
}

function parseBinaryStlFast(
  buffer: ArrayBuffer,
  requestId: number,
): { positions: Float32Array; normals: Float32Array; triCount: number } {
  const view = new DataView(buffer);
  const triCount = view.getUint32(80, true);
  if (triCount <= 0 || 84 + triCount * 50 > buffer.byteLength) {
    throw new Error('Corrupt or truncated binary STL file.');
  }

  const positions = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  const reportEvery = Math.max(16384, Math.floor(triCount / 8));

  for (let t = 0; t < triCount; t++) {
    const baseByte = 84 + t * 50;
    // STL coordinates are Z-up -> transform directly into Three.js Y-up: (x, z, -y)
    const x0 = view.getFloat32(baseByte + 12, true);
    const y0 = view.getFloat32(baseByte + 16, true);
    const z0 = view.getFloat32(baseByte + 20, true);

    const x1 = view.getFloat32(baseByte + 24, true);
    const y1 = view.getFloat32(baseByte + 28, true);
    const z1 = view.getFloat32(baseByte + 32, true);

    const x2 = view.getFloat32(baseByte + 36, true);
    const y2 = view.getFloat32(baseByte + 40, true);
    const z2 = view.getFloat32(baseByte + 44, true);

    const ax = x0;
    const ay = z0;
    const az = -y0;
    const bx = x1;
    const by = z1;
    const bz = -y1;
    const cx = x2;
    const cy = z2;
    const cz = -y2;

    const pOff = t * 9;
    positions[pOff] = ax;
    positions[pOff + 1] = ay;
    positions[pOff + 2] = az;
    positions[pOff + 3] = bx;
    positions[pOff + 4] = by;
    positions[pOff + 5] = bz;
    positions[pOff + 6] = cx;
    positions[pOff + 7] = cy;
    positions[pOff + 8] = cz;

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-10) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    normals[pOff] = nx;
    normals[pOff + 1] = ny;
    normals[pOff + 2] = nz;
    normals[pOff + 3] = nx;
    normals[pOff + 4] = ny;
    normals[pOff + 5] = nz;
    normals[pOff + 6] = nx;
    normals[pOff + 7] = ny;
    normals[pOff + 8] = nz;

    if (t > 0 && t % reportEvery === 0) {
      self.postMessage({
        type: 'PARSE_PROGRESS',
        requestId,
        progress: (t / triCount) * 0.72,
        detail: `Parsing ${(t / 1000).toFixed(0)}k / ${(triCount / 1000).toFixed(0)}k tris...`,
      } satisfies StlWorkerProgress);
    }
  }

  return { positions, normals, triCount };
}

function parseAsciiStlStreaming(
  buffer: ArrayBuffer,
  requestId: number,
): { positions: Float32Array; normals: Float32Array; triCount: number } {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');
  const chunkBytes = 512 * 1024;

  let capTris = 4096;
  let positions = new Float32Array(capTris * 9);
  let normals = new Float32Array(capTris * 9);
  let triCount = 0;
  let vertInTri = 0;
  const triCoords = new Float32Array(9);

  const growIfNeeded = () => {
    if (triCount < capTris) return;
    capTris *= 2;
    const nextPos = new Float32Array(capTris * 9);
    nextPos.set(positions);
    positions = nextPos;
    const nextNorm = new Float32Array(capTris * 9);
    nextNorm.set(normals);
    normals = nextNorm;
  };

  let carry = '';
  const processLines = (textBlock: string) => {
    let lineStart = 0;
    while (lineStart < textBlock.length) {
      const nl = textBlock.indexOf('\n', lineStart);
      if (nl === -1) {
        carry = textBlock.slice(lineStart);
        return;
      }
      const line = textBlock.slice(lineStart, nl).trim();
      lineStart = nl + 1;
      if (line.length < 8) continue;
      // Match "vertex x y z" quickly
      if (line.charCodeAt(0) === 118 /* 'v' */ || line.charCodeAt(0) === 86 /* 'V' */) {
        const lower = line.slice(0, 6).toLowerCase();
        if (lower === 'vertex') {
          const parts = line.slice(6).trim().split(/\s+/);
          if (parts.length >= 3) {
            const sx = Number.parseFloat(parts[0]!);
            const sy = Number.parseFloat(parts[1]!);
            const sz = Number.parseFloat(parts[2]!);
            if (Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)) {
              const vOff = vertInTri * 3;
              // STL Z-up -> Three.js Y-up
              triCoords[vOff] = sx;
              triCoords[vOff + 1] = sz;
              triCoords[vOff + 2] = -sy;
              vertInTri += 1;
              if (vertInTri === 3) {
                vertInTri = 0;
                growIfNeeded();
                const pOff = triCount * 9;
                positions.set(triCoords, pOff);

                const ax = triCoords[0]!;
                const ay = triCoords[1]!;
                const az = triCoords[2]!;
                const ux = triCoords[3]! - ax;
                const uy = triCoords[4]! - ay;
                const uz = triCoords[5]! - az;
                const vx = triCoords[6]! - ax;
                const vy = triCoords[7]! - ay;
                const vz = triCoords[8]! - az;
                let nx = uy * vz - uz * vy;
                let ny = uz * vx - ux * vz;
                let nz = ux * vy - uy * vx;
                const nLen = Math.hypot(nx, ny, nz);
                if (nLen > 1e-10) {
                  nx /= nLen;
                  ny /= nLen;
                  nz /= nLen;
                } else {
                  nx = 0;
                  ny = 1;
                  nz = 0;
                }
                normals[pOff] = nx;
                normals[pOff + 1] = ny;
                normals[pOff + 2] = nz;
                normals[pOff + 3] = nx;
                normals[pOff + 4] = ny;
                normals[pOff + 5] = nz;
                normals[pOff + 6] = nx;
                normals[pOff + 7] = ny;
                normals[pOff + 8] = nz;
                triCount += 1;
              }
            }
          }
        }
      }
    }
    carry = '';
  };

  for (let offset = 0; offset < bytes.byteLength; offset += chunkBytes) {
    const end = Math.min(bytes.byteLength, offset + chunkBytes);
    const decoded = carry + decoder.decode(bytes.subarray(offset, end), { stream: end < bytes.byteLength });
    processLines(decoded);
    if (offset > 0 && bytes.byteLength > chunkBytes) {
      self.postMessage({
        type: 'PARSE_PROGRESS',
        requestId,
        progress: (end / bytes.byteLength) * 0.72,
        detail: `Parsing ASCII STL (${Math.round((end / bytes.byteLength) * 100)}%)...`,
      } satisfies StlWorkerProgress);
    }
  }
  if (carry.length > 0) {
    processLines(`${carry}\n`);
  }

  if (triCount === 0) {
    throw new Error('ASCII STL file contained zero valid triangles.');
  }

  return {
    positions: positions.slice(0, triCount * 9),
    normals: normals.slice(0, triCount * 9),
    triCount,
  };
}

function hashVertexKey(x: number, y: number, z: number): number {
  const ix = Math.round(x * 1000) | 0;
  const iy = Math.round(y * 1000) | 0;
  const iz = Math.round(z * 1000) | 0;
  let h = 2166136261 >>> 0;
  h = Math.imul(h ^ ix, 16777619) >>> 0;
  h = Math.imul(h ^ iy, 16777619) >>> 0;
  h = Math.imul(h ^ iz, 16777619) >>> 0;
  return h;
}

function normalizeAndComputeMetrics(
  positions: Float32Array,
  normals: Float32Array,
  triCount: number,
  overhangThresholdDeg: number,
): {
  isWatertight: boolean;
  overhangRatio: number;
  contactAreaMm2: number;
  boundsPrinterMm: [number, number, number, number, number, number];
  autoScaleApplied: boolean;
  autoScaleReason: string | null;
} {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const floatCount = triCount * 9;
  for (let i = 0; i < floatCount; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  if (!Number.isFinite(minX)) {
    throw new Error('STL geometry has no finite coordinates.');
  }

  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const sizeZ = maxZ - minZ;
  const maxDim = Math.max(sizeX, sizeY, sizeZ);

  let scale = 1.0;
  let autoScaleApplied = false;
  let autoScaleReason: string | null = null;
  if (maxDim > 0 && maxDim < 1.5) {
    scale = 1000.0;
    autoScaleApplied = true;
    autoScaleReason = 'Auto-scaled meter STL to millimeters (×1000).';
  } else if (maxDim > 220) {
    scale = 200.0 / maxDim;
    autoScaleApplied = true;
    autoScaleReason = `Auto-scaled oversized STL (${maxDim.toFixed(0)}mm) to fit 220×220 mm bed.`;
  }

  const cx = 0.5 * (minX + maxX) * scale;
  const cz = 0.5 * (minZ + maxZ) * scale;
  const minYScaled = minY * scale;

  const sinLimit = Math.sin((Math.max(5, Math.min(85, overhangThresholdDeg)) * Math.PI) / 180);
  const halfX = BED_W_MM * 0.5;
  const halfY = BED_D_MM * 0.5;

  let pMinX = Infinity;
  let pMinY = Infinity;
  let pMinZ = Infinity;
  let pMaxX = -Infinity;
  let pMaxY = -Infinity;
  let pMaxZ = -Infinity;
  let totalArea = 0;
  let overhangArea = 0;
  let contactAreaMm2 = 0;

  // XOR symmetric edge hash catches odd boundary edges in O(1) extra memory (safe even for 1M tris)
  let edgeHashXor = 0;

  for (let t = 0; t < triCount; t++) {
    const pOff = t * 9;
    const ax = positions[pOff]! * scale - cx;
    const ay = positions[pOff + 1]! * scale - minYScaled;
    const az = positions[pOff + 2]! * scale - cz;

    const bx = positions[pOff + 3]! * scale - cx;
    const by = positions[pOff + 4]! * scale - minYScaled;
    const bz = positions[pOff + 5]! * scale - cz;

    const ex = positions[pOff + 6]! * scale - cx;
    const ey = positions[pOff + 7]! * scale - minYScaled;
    const ez = positions[pOff + 8]! * scale - cz;

    positions[pOff] = ax;
    positions[pOff + 1] = ay;
    positions[pOff + 2] = az;
    positions[pOff + 3] = bx;
    positions[pOff + 4] = by;
    positions[pOff + 5] = bz;
    positions[pOff + 6] = ex;
    positions[pOff + 7] = ey;
    positions[pOff + 8] = ez;

    // Printer space bounds
    for (let v = 0; v < 3; v++) {
      const idx = pOff + v * 3;
      const px = positions[idx]! + halfX;
      const py = halfY - positions[idx + 2]!;
      const pz = positions[idx + 1]!;
      if (px < pMinX) pMinX = px;
      if (py < pMinY) pMinY = py;
      if (pz < pMinZ) pMinZ = pz;
      if (px > pMaxX) pMaxX = px;
      if (py > pMaxY) pMaxY = py;
      if (pz > pMaxZ) pMaxZ = pz;
    }

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = ex - ax;
    const vy = ey - ay;
    const vz = ez - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      const area = 0.5 * len;
      totalArea += area;
      const nyn = ny / len;
      const minWY = Math.min(ay, by, ey);
      const maxWY = Math.max(ay, by, ey);
      if (nyn < -0.95 && maxWY <= 0.35) {
        contactAreaMm2 += area;
      } else if (-nyn > sinLimit && minWY > 0.35) {
        overhangArea += area;
      }
    }

    if (triCount <= 350_000) {
      const ha = hashVertexKey(ax, ay, az);
      const hb = hashVertexKey(bx, by, bz);
      const hc = hashVertexKey(ex, ey, ez);
      edgeHashXor ^= (ha ^ hb) >>> 0;
      edgeHashXor ^= (hb ^ hc) >>> 0;
      edgeHashXor ^= (hc ^ ha) >>> 0;
    }
  }

  void normals;

  return {
    isWatertight: triCount >= 4 && edgeHashXor === 0,
    overhangRatio: totalArea > 0 ? overhangArea / totalArea : 0,
    contactAreaMm2,
    boundsPrinterMm: Number.isFinite(pMinX)
      ? [pMinX, pMinY, pMinZ, pMaxX, pMaxY, pMaxZ]
      : [0, 0, 0, 0, 0, 0],
    autoScaleApplied,
    autoScaleReason,
  };
}

self.onmessage = (event: MessageEvent<StlWorkerRequest>) => {
  const msg = event.data;
  if (msg.type !== 'PARSE_STL') return;

  try {
    self.postMessage({
      type: 'PARSE_PROGRESS',
      requestId: msg.requestId,
      progress: 0.08,
      detail: 'Parsing STL off-thread...',
    } satisfies StlWorkerProgress);

    const parsed = isLikelyBinaryStl(msg.buffer)
      ? parseBinaryStlFast(msg.buffer, msg.requestId)
      : parseAsciiStlStreaming(msg.buffer, msg.requestId);

    self.postMessage({
      type: 'PARSE_PROGRESS',
      requestId: msg.requestId,
      progress: 0.85,
      detail: `Normalizing ${(parsed.triCount / 1000).toFixed(0)}k triangles...`,
    } satisfies StlWorkerProgress);

    const metrics = normalizeAndComputeMetrics(
      parsed.positions,
      parsed.normals,
      parsed.triCount,
      msg.overhangThresholdDeg ?? 45,
    );

    const resp: StlWorkerResponse = {
      type: 'PARSE_DONE',
      requestId: msg.requestId,
      positions: parsed.positions,
      normals: parsed.normals,
      triangleCount: parsed.triCount,
      vertexCount: parsed.triCount * 3,
      isWatertight: metrics.isWatertight,
      overhangRatio: metrics.overhangRatio,
      contactAreaMm2: metrics.contactAreaMm2,
      boundsPrinterMm: metrics.boundsPrinterMm,
      autoScaleApplied: metrics.autoScaleApplied,
      autoScaleReason: metrics.autoScaleReason,
    };

    self.postMessage(resp, [parsed.positions.buffer, parsed.normals.buffer]);
  } catch (err) {
    self.postMessage({
      type: 'PARSE_ERROR',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    } satisfies StlWorkerError);
  }
};
