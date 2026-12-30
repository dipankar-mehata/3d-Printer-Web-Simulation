export function clamp(val, min, max) {
  if (!Number.isFinite(val)) return min;
  return val < min ? min : val > max ? max : val;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad) {
  return (rad * 180) / Math.PI;
}

export function rotate2D(x, y, cx, cy, cosA, sinA) {
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * cosA - dy * sinA, cy + dx * sinA + dy * cosA];
}

export function stadiumBeadArea(lineWidthMm, layerHeightMm) {
  const w = Math.max(0.15, lineWidthMm);
  const h = Math.max(0.04, Math.min(w, layerHeightMm));
  return (w - h) * h + Math.PI * (h * 0.5) * (h * 0.5);
}

export function computeDeltaE(lengthMm, lineWidthMm, layerHeightMm, filamentDiaMm = 1.75) {
  if (!Number.isFinite(lengthMm) || lengthMm <= 0) return 0;
  const beadArea = stadiumBeadArea(lineWidthMm, layerHeightMm);
  const filArea = Math.PI * (filamentDiaMm * 0.5) * (filamentDiaMm * 0.5);
  return (beadArea * lengthMm) / Math.max(1e-6, filArea);
}

export function formatDuration(seconds) {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export function rdpSimplify(points, epsilon = 0.04) {
  const n = points.length;
  if (n <= 3) return points;
  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];

  while (stack.length > 0) {
    const pair = stack.pop();
    const start = pair[0];
    const end = pair[1];
    if (end - start <= 1) continue;
    const ax = points[start][0];
    const ay = points[start][1];
    const bx = points[end][0];
    const by = points[end][1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let idx = start;
    for (let i = start + 1; i < end; i++) {
      const px = points[i][0];
      const py = points[i][1];
      let dSq;
      if (lenSq < 1e-12) {
        dSq = (px - ax) * (px - ax) + (py - ay) * (py - ay);
      } else {
        const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
        const qx = ax + t * dx;
        const qy = ay + t * dy;
        dSq = (px - qx) * (px - qx) + (py - qy) * (py - qy);
      }
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        idx = i;
      }
    }
    if (maxDistSq > epsSq) {
      keep[idx] = 1;
      stack.push([start, idx], [idx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

export function pointInPolygon(px, py, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function polygonSignedArea(poly) {
  let area = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

export function polygonCentroid(poly) {
  let sx = 0;
  let sy = 0;
  const n = poly.length || 1;
  for (let i = 0; i < poly.length; i++) {
    sx += poly[i][0];
    sy += poly[i][1];
  }
  return [sx / n, sy / n];
}

export function insetPolygon(poly, dist) {
  const n = poly.length;
  if (n < 3 || dist === 0) return poly;
  const sign = polygonSignedArea(poly) >= 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const dx1 = curr[0] - prev[0];
    const dy1 = curr[1] - prev[1];
    const l1 = Math.hypot(dx1, dy1) || 1;
    const dx2 = next[0] - curr[0];
    const dy2 = next[1] - curr[1];
    const l2 = Math.hypot(dx2, dy2) || 1;
    const nx1 = (-dy1 / l1) * sign;
    const ny1 = (dx1 / l1) * sign;
    const nx2 = (-dy2 / l2) * sign;
    const ny2 = (dx2 / l2) * sign;
    let bx = nx1 + nx2;
    let by = ny1 + ny2;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-4) {
      out.push([curr[0] + nx1 * dist, curr[1] + ny1 * dist]);
    } else {
      bx /= bl;
      by /= bl;
      const denom = Math.max(0.4, bx * nx1 + by * ny1);
      const scale = Math.min(Math.abs(dist) * 1.8, Math.abs(dist) / denom) * Math.sign(dist);
      out.push([curr[0] + bx * scale, curr[1] + by * scale]);
    }
  }
  return out;
}

export function spatialHashKey(x, y, invCell) {
  return `${Math.round(x * invCell)},${Math.round(y * invCell)}`;
}

export function checkBounds(boundsMm, limit) {
  if (!boundsMm || !limit) return { inBounds: true, outReason: '' };
  const [minX, minY, minZ, maxX, maxY, maxZ] = boundsMm;
  const tol = 0.5;
  if (
    minX < -tol ||
    minY < -tol ||
    minZ < -tol ||
    maxX > limit.widthMm + tol ||
    maxY > limit.depthMm + tol ||
    maxZ > limit.heightMm + tol
  ) {
    return {
      inBounds: false,
      outReason: `Exceeds ${limit.widthMm}×${limit.depthMm}×${limit.heightMm} mm print area`,
    };
  }
  return { inBounds: true, outReason: '' };
}
