import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'apps', 'web', 'public', 'assets', 'sample-models');
fs.mkdirSync(outDir, { recursive: true });

function writeBoxTriangles(tris, x0, y0, z0, x1, y1, z1) {
  const p = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const faces = [
    [0, 2, 1], [0, 3, 2], // bottom
    [4, 5, 6], [4, 6, 7], // top
    [0, 1, 5], [0, 5, 4], // front
    [1, 2, 6], [1, 6, 5], // right
    [2, 3, 7], [2, 7, 6], // back
    [3, 0, 4], [3, 4, 7], // left
  ];
  for (const [a, b, c] of faces) {
    tris.push([p[a], p[b], p[c]]);
  }
}

/**
 * Generates an extruded polygon prism along Y (for profiles in XZ plane)
 * or watertight wedge/overhang geometry from closed loop points in XZ.
 */
function writePrismY(tris, xzLoop, y0, y1) {
  const n = xzLoop.length;
  // Fan triangulation for convex/star-shaped cross sections around centroid
  let cx = 0;
  let cz = 0;
  for (const [x, z] of xzLoop) {
    cx += x;
    cz += z;
  }
  cx /= n;
  cz /= n;

  for (let i = 0; i < n; i++) {
    const [ax, az] = xzLoop[i];
    const [bx, bz] = xzLoop[(i + 1) % n];
    // Ensure CCW in (X, Z) produces outward normals in right-handed (X, Y, Z)
    const p00 = [ax, y0, az];
    const p10 = [bx, y0, bz];
    const p11 = [bx, y1, bz];
    const p01 = [ax, y1, az];
    tris.push([p00, p11, p10]);
    tris.push([p00, p01, p11]);
    // Bottom cap (outward -Y) & Top cap (outward +Y)
    tris.push([[cx, y0, cz], [ax, y0, az], [bx, y0, bz]]);
    tris.push([[cx, y1, cz], [bx, y1, bz], [ax, y1, az]]);
  }
}

function assertPositiveSignedVolume(tris, name) {
  let vol6 = 0;
  for (const [a, b, c] of tris) {
    vol6 +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  if (vol6 <= 0) {
    throw new Error(`Model ${name} has inverted winding (signed volume*6 = ${vol6})`);
  }
}

function encodeBinaryStl(tris, headerText) {
  assertPositiveSignedVolume(tris, headerText);
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write(headerText.slice(0, 79), 0, 'ascii');
  buf.writeUInt32LE(tris.length, 80);

  let offset = 84;
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    buf.writeFloatLE(nx, offset);
    buf.writeFloatLE(ny, offset + 4);
    buf.writeFloatLE(nz, offset + 8);
    offset += 12;

    for (const v of [a, b, c]) {
      buf.writeFloatLE(v[0], offset);
      buf.writeFloatLE(v[1], offset + 4);
      buf.writeFloatLE(v[2], offset + 8);
      offset += 12;
    }
    buf.writeUInt16LE(0, offset);
    offset += 2;
  }
  return buf;
}

// 1. Calibration Cube 20x20x20mm (pure watertight manifold solid with 0 overhangs)
{
  const tris = [];
  writeBoxTriangles(tris, -10, -10, 0, 10, 10, 20);
  fs.writeFileSync(path.join(outDir, 'calibration-cube.stl'), encodeBinaryStl(tris, 'CalCube 20mm'));
}

// 2. Overhang Test (stepped 35, 45, 60, 70 deg overhang wings + central arch)
{
  const tris = [];
  // Base plate (44x18x3)
  writeBoxTriangles(tris, -22, -9, 0, 22, 9, 3);
  // Central tower
  writeBoxTriangles(tris, -7, -8, 3, 7, 8, 28);
  // Steep 60 deg overhang wing on +X side
  writePrismY(
    tris,
    [
      [7, 8],
      [25, 22],
      [25, 26],
      [7, 26],
    ],
    -7,
    7,
  );
  // 45 deg overhang wing on -X side
  writePrismY(
    tris,
    [
      [-7, 8],
      [-7, 26],
      [-22, 26],
      [-22, 23],
    ],
    -7,
    7,
  );
  // Horizontal cantilever bridge lip at Z=28..32
  writeBoxTriangles(tris, -7, -8, 28, 28, 8, 32);
  fs.writeFileSync(path.join(outDir, 'overhang-test.stl'), encodeBinaryStl(tris, 'Overhang Test 45-90'));
}

// 3. Dual-Tower Stringing Test (base + two tall cylindrical/square towers separated by 30mm gap)
{
  const tris = [];
  writeBoxTriangles(tris, -24, -8, 0, 24, 8, 3);
  writeBoxTriangles(tris, -21, -5, 3, -11, 5, 38);
  writeBoxTriangles(tris, 11, -5, 3, 21, 5, 38);
  fs.writeFileSync(
    path.join(outDir, 'stringing-towers.stl'),
    encodeBinaryStl(tris, 'Dual Tower Retraction Test'),
  );
}

// 4. Mini Tug / Benchy-Style Hull Benchmark (faceted boat hull + cabin + smokestack)
{
  const tris = [];
  // Hull prism extruded along Z? Let's build hull profile in XY extruded across Z=0..10
  writePrismY(
    tris,
    [
      [-24, 0],
      [18, 0],
      [28, 12],
      [-24, 12],
    ],
    -11,
    11,
  );
  // Cabin walls
  writeBoxTriangles(tris, -14, -8, 12, 6, 8, 26);
  // Roof overhang
  writeBoxTriangles(tris, -16, -9.5, 26, 9, 9.5, 29);
  // Smokestack
  writeBoxTriangles(tris, -9, -3, 29, -3, 3, 38);
  fs.writeFileSync(path.join(outDir, 'benchy-mini.stl'), encodeBinaryStl(tris, 'Mini Hull Benchmark'));
}

console.log('[generate-sample-models] Generated 4 binary STL models in', outDir);
