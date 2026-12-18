import {
  allocateCommandBuffer,
  type BeadSegment,
  CMD_PAYLOAD_STRIDE,
  CommandOpcode,
  type CommandRecord,
  type CompiledCommandBuffer,
  FeatureTypeCode,
  type FeatureTypeValue,
  type GcodeDialect,
  type GcodeTimeline,
  readCommand,
  type TimelineSegment,
  writeCommand,
} from '@lab/protocol';

export function isSupportOrAdhesionFeature(feature: FeatureTypeValue): boolean {
  return (
    feature === FeatureTypeCode.SUPPORT ||
    feature === FeatureTypeCode.SKIRT ||
    feature === FeatureTypeCode.BRIM ||
    feature === FeatureTypeCode.PRIME
  );
}

const FEATURE_TAG_MAP: Record<string, FeatureTypeValue> = {
  'WALL-OUTER': FeatureTypeCode.WALL_OUTER,
  'OUTER-WALL': FeatureTypeCode.WALL_OUTER,
  'OUTER WALL': FeatureTypeCode.WALL_OUTER,
  'EXTERNAL PERIMETER': FeatureTypeCode.WALL_OUTER,
  'WALL-INNER': FeatureTypeCode.WALL_INNER,
  'INNER-WALL': FeatureTypeCode.WALL_INNER,
  'INNER WALL': FeatureTypeCode.WALL_INNER,
  PERIMETER: FeatureTypeCode.WALL_INNER,
  OVERHANG: FeatureTypeCode.WALL_OUTER,
  'OVERHANG WALL': FeatureTypeCode.WALL_OUTER,
  SKIN: FeatureTypeCode.INFILL,
  'SOLID INFILL': FeatureTypeCode.INFILL,
  'TOP SOLID INFILL': FeatureTypeCode.INFILL,
  'TOP SURFACE': FeatureTypeCode.INFILL,
  'BOTTOM SURFACE': FeatureTypeCode.INFILL,
  INFILL: FeatureTypeCode.INFILL,
  FILL: FeatureTypeCode.INFILL,
  'INTERNAL INFILL': FeatureTypeCode.INFILL,
  'SPARSE INFILL': FeatureTypeCode.INFILL,
  'BRIDGE INFILL': FeatureTypeCode.INFILL,
  SUPPORT: FeatureTypeCode.SUPPORT,
  'SUPPORT-TREE': FeatureTypeCode.SUPPORT,
  'SUPPORT-INTERFACE': FeatureTypeCode.SUPPORT,
  'SUPPORT MATERIAL': FeatureTypeCode.SUPPORT,
  'SUPPORT MATERIAL INTERFACE': FeatureTypeCode.SUPPORT,
  'TREE SUPPORT': FeatureTypeCode.SUPPORT,
  SKIRT: FeatureTypeCode.SKIRT,
  'SKIRT/BRIM': FeatureTypeCode.SKIRT,
  BRIM: FeatureTypeCode.BRIM,
  PRIME: FeatureTypeCode.PRIME,
  'PRIME TOWER': FeatureTypeCode.PRIME,
  TRAVEL: FeatureTypeCode.TRAVEL,
  CUSTOM: FeatureTypeCode.WALL_INNER,
};

function detectDialect(headerText: string): GcodeDialect {
  const lower = headerText.slice(0, 6000).toLowerCase();
  if (lower.includes('orcaslicer')) return 'orca';
  if (lower.includes('bambu studio') || lower.includes('bambustudio')) return 'bambu';
  if (lower.includes('prusaslicer') || lower.includes('superslicer')) return 'prusaslicer';
  if (lower.includes('cura_steamengine') || lower.includes('flavor:marlin')) return 'cura';
  if (lower.includes('klipper') || lower.includes('print_start') || lower.includes('set_heater_temperature')) {
    return 'klipper';
  }
  return 'marlin';
}

function parseParam(line: string, letter: string): number | null {
  const len = line.length;
  for (let i = 0; i < len; i++) {
    const ch = line.charCodeAt(i);
    if (ch === 59 /* ; */) break;
    if (
      (line[i] === letter || line[i]?.toUpperCase() === letter) &&
      (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')
    ) {
      let end = i + 1;
      while (end < len) {
        const c = line.charCodeAt(end);
        if (c === 32 || c === 9 || c === 59 || c === 13) break;
        end += 1;
      }
      if (end > i + 1) {
        const num = Number.parseFloat(line.slice(i + 1, end));
        if (Number.isFinite(num)) return num;
      }
    }
  }
  return null;
}

function extractCommandToken(rawLine: string): string {
  const semi = rawLine.indexOf(';');
  const code = (semi >= 0 ? rawLine.slice(0, semi) : rawLine).trim();
  if (!code) return '';
  const spaceIdx = code.search(/\s/);
  return (spaceIdx >= 0 ? code.slice(0, spaceIdx) : code).toUpperCase();
}

/**
 * Compiles Marlin/Klipper/Cura/PrusaSlicer/Orca/Bambu G-code into a compact SoA binary
 * command ring buffer (`Uint8Array` opcodes + `Float32Array` payloads), including G2/G3
 * arc interpolation, multi-slicer layer/type comments, duration, filament usage & bounds.
 */
export function compileGcodeToCommandBuffer(gcode: string): CompiledCommandBuffer {
  const dialect = detectDialect(gcode);
  const lines = gcode.split(/\r?\n/);
  let capacity = Math.max(32, lines.length + 32);
  let { opcodes, payloads } = allocateCommandBuffer(capacity);

  const ensureCapacity = (extraNeeded: number) => {
    if (count + extraNeeded <= capacity) return;
    while (count + extraNeeded > capacity) {
      capacity *= 2;
    }
    const next = allocateCommandBuffer(capacity);
    next.opcodes.set(opcodes);
    next.payloads.set(payloads);
    opcodes = next.opcodes;
    payloads = next.payloads;
  };

  const pushCmd = (rec: CommandRecord) => {
    ensureCapacity(1);
    writeCommand(opcodes, payloads, count++, rec);
  };

  let count = 0;
  let relativePos = false;
  let relativeE = false;
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curE = 0;
  let curF = 1800; // mm/min (30 mm/s default)
  let curNozzleTemp = 0;
  let curBedTemp = 0;
  let curFan = 0;
  let curFeature: FeatureTypeValue = FeatureTypeCode.WALL_OUTER;
  let curLayer = 0;
  let maxLayer = 0;
  let hasExplicitLayerTag = false;
  let lastMoveZ = 0;
  let estimatedDurationSec = 0;
  let totalExtrudedMm = 0;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const trackExtBounds = (x: number, y: number, z: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]?.trim() ?? '';
    if (!raw) continue;

    if (raw.startsWith(';')) {
      const upper = raw.toUpperCase();
      if (upper.startsWith(';LAYER:')) {
        const layerNum = Number.parseInt(raw.slice(7).trim(), 10);
        if (Number.isFinite(layerNum) && layerNum >= 0) {
          hasExplicitLayerTag = true;
          curLayer = layerNum;
          if (layerNum > maxLayer) maxLayer = layerNum;
          pushCmd({
            opcode: CommandOpcode.SET_LAYER,
            x: 0,
            y: 0,
            z: curZ,
            e: 0,
            f: 0,
            temp: curNozzleTemp,
            fan: curFan,
            featureType: curFeature,
            layerIdx: curLayer,
          });
        }
      } else if (upper.startsWith(';LAYER_CHANGE')) {
        if (!hasExplicitLayerTag && (count > 0 || curZ > 0)) {
          curLayer += 1;
          if (curLayer > maxLayer) maxLayer = curLayer;
          pushCmd({
            opcode: CommandOpcode.SET_LAYER,
            x: 0,
            y: 0,
            z: curZ,
            e: 0,
            f: 0,
            temp: curNozzleTemp,
            fan: curFan,
            featureType: curFeature,
            layerIdx: curLayer,
          });
        }
      } else if (upper.startsWith(';TYPE:') || upper.startsWith(';FEATURE:')) {
        const tag = raw.slice(raw.indexOf(':') + 1).trim().toUpperCase();
        curFeature = FEATURE_TAG_MAP[tag] ?? FeatureTypeCode.WALL_INNER;
        pushCmd({
          opcode: CommandOpcode.SET_FEATURE_TYPE,
          x: 0,
          y: 0,
          z: curZ,
          e: 0,
          f: 0,
          temp: curNozzleTemp,
          fan: curFan,
          featureType: curFeature,
          layerIdx: curLayer,
        });
      }
      continue;
    }

    const cmd = extractCommandToken(raw);
    if (!cmd) continue;

    if (cmd === 'G0' || cmd === 'G1') {
      const px = parseParam(raw, 'X');
      const py = parseParam(raw, 'Y');
      const pz = parseParam(raw, 'Z');
      const pe = parseParam(raw, 'E');
      const pf = parseParam(raw, 'F');

      const clampCoord = (v: number, min: number, max: number) =>
        Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : 0;

      if (pf !== null && Number.isFinite(pf) && pf > 0) {
        curF = Math.max(60, Math.min(18000, pf));
      }

      const rawNextX = px === null ? curX : relativePos ? curX + px : px;
      const rawNextY = py === null ? curY : relativePos ? curY + py : py;
      const rawNextZ = pz === null ? curZ : relativePos ? curZ + pz : pz;
      const nextX = clampCoord(rawNextX, -20, 260);
      const nextY = clampCoord(rawNextY, -20, 260);
      const nextZ = clampCoord(rawNextZ, -10, 270);
      const rawDeltaE = pe === null ? 0 : relativeE ? pe : pe - curE;
      const deltaE = Number.isFinite(rawDeltaE) ? Math.max(-50, Math.min(500, rawDeltaE)) : 0;
      const nextE = pe === null ? curE : relativeE ? curE + deltaE : Number.isFinite(pe) ? pe : curE;

      const dist = Math.hypot(nextX - curX, nextY - curY, nextZ - curZ);
      if (dist <= 1e-5 && Math.abs(deltaE) <= 1e-5) {
        curX = nextX;
        curY = nextY;
        curZ = nextZ;
        curE = nextE;
        continue;
      }
      const speedMmS = Math.max(1, curF / 60);
      const segDist = dist > 0 ? dist : Math.abs(deltaE);
      estimatedDurationSec += segDist / speedMmS;

      if (deltaE > 0) {
        totalExtrudedMm += deltaE;
        if (curFeature !== FeatureTypeCode.PRIME) {
          trackExtBounds(curX, curY, curZ);
          trackExtBounds(nextX, nextY, nextZ);
        }
        if (!hasExplicitLayerTag && nextZ > lastMoveZ + 0.04) {
          curLayer += 1;
          if (curLayer > maxLayer) maxLayer = curLayer;
          lastMoveZ = nextZ;
          pushCmd({
            opcode: CommandOpcode.SET_LAYER,
            x: 0,
            y: 0,
            z: nextZ,
            e: 0,
            f: 0,
            temp: curNozzleTemp,
            fan: curFan,
            featureType: curFeature,
            layerIdx: curLayer,
          });
        } else if (lastMoveZ === 0 && nextZ > 0) {
          lastMoveZ = nextZ;
        }
      }

      const isExtrusion = cmd === 'G1' && (deltaE !== 0 || dist > 0);
      const feat =
        cmd === 'G0' || deltaE <= 0
          ? deltaE < 0
            ? FeatureTypeCode.TRAVEL
            : curFeature === FeatureTypeCode.PRIME
              ? FeatureTypeCode.PRIME
              : deltaE === 0
                ? FeatureTypeCode.TRAVEL
                : curFeature
          : curFeature;

      pushCmd({
        opcode: isExtrusion ? CommandOpcode.MOVE_EXTRUSION : CommandOpcode.MOVE_RAPID,
        x: nextX,
        y: nextY,
        z: nextZ,
        e: deltaE,
        f: curF,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: feat,
        layerIdx: curLayer,
      });

      curX = nextX;
      curY = nextY;
      curZ = nextZ;
      curE = nextE;
    } else if (cmd === 'G2' || cmd === 'G3') {
      const clockwise = cmd === 'G2';
      const px = parseParam(raw, 'X');
      const py = parseParam(raw, 'Y');
      const pz = parseParam(raw, 'Z');
      const pe = parseParam(raw, 'E');
      const pf = parseParam(raw, 'F');
      const pi = parseParam(raw, 'I') ?? 0;
      const pj = parseParam(raw, 'J') ?? 0;
      const pr = parseParam(raw, 'R');

      if (pf !== null && pf > 0) curF = pf;

      const endX = px === null ? curX : relativePos ? curX + px : px;
      const endY = py === null ? curY : relativePos ? curY + py : py;
      const endZ = pz === null ? curZ : relativePos ? curZ + pz : pz;
      const totalDeltaE = pe === null ? 0 : relativeE ? pe : pe - curE;
      const nextE = pe === null ? curE : relativeE ? curE + pe : pe;

      let cx = curX + pi;
      let cy = curY + pj;
      if (pr !== null && pr !== 0 && pi === 0 && pj === 0) {
        const dx = endX - curX;
        const dy = endY - curY;
        const d = Math.hypot(dx, dy);
        if (d > 1e-5) {
          const rAbs = Math.abs(pr);
          const h = Math.sqrt(Math.max(0, rAbs * rAbs - (d * 0.5) ** 2));
          const mx = (curX + endX) * 0.5;
          const my = (curY + endY) * 0.5;
          const nx = -dy / d;
          const ny = dx / d;
          const sign = (pr > 0) === !clockwise ? 1 : -1;
          cx = mx + nx * h * sign;
          cy = my + ny * h * sign;
        }
      }

      const radius = Math.hypot(curX - cx, curY - cy);
      const startAngle = Math.atan2(curY - cy, curX - cx);
      const endAngle = Math.atan2(endY - cy, endX - cx);
      let sweep = endAngle - startAngle;
      if (clockwise) {
        if (sweep >= 0) sweep -= Math.PI * 2;
        if (Math.hypot(endX - curX, endY - curY) < 1e-4) sweep = -Math.PI * 2;
      } else {
        if (sweep <= 0) sweep += Math.PI * 2;
        if (Math.hypot(endX - curX, endY - curY) < 1e-4) sweep = Math.PI * 2;
      }

      const arcLen = Math.max(0.1, Math.abs(sweep) * radius);
      const segments = Math.max(2, Math.min(48, Math.ceil(arcLen / 0.8)));
      const speedMmS = Math.max(1, curF / 60);
      estimatedDurationSec += arcLen / speedMmS;
      if (totalDeltaE > 0) totalExtrudedMm += totalDeltaE;

      const stepE = totalDeltaE / segments;
      const feat = totalDeltaE > 0 ? curFeature : FeatureTypeCode.TRAVEL;
      let sx = curX;
      let sy = curY;
      let sz = curZ;
      for (let s = 1; s <= segments; s++) {
        const frac = s / segments;
        const ang = startAngle + sweep * frac;
        const nx = s === segments ? endX : cx + Math.cos(ang) * radius;
        const ny = s === segments ? endY : cy + Math.sin(ang) * radius;
        const nz = curZ + (endZ - curZ) * frac;
        if (totalDeltaE > 0 && curFeature !== FeatureTypeCode.PRIME) {
          trackExtBounds(sx, sy, sz);
          trackExtBounds(nx, ny, nz);
        }
        pushCmd({
          opcode: totalDeltaE !== 0 ? CommandOpcode.MOVE_EXTRUSION : CommandOpcode.MOVE_RAPID,
          x: nx,
          y: ny,
          z: nz,
          e: stepE,
          f: curF,
          temp: curNozzleTemp,
          fan: curFan,
          featureType: feat,
          layerIdx: curLayer,
        });
        sx = nx;
        sy = ny;
        sz = nz;
      }

      curX = endX;
      curY = endY;
      curZ = endZ;
      curE = nextE;
    } else if (cmd === 'G28') {
      pushCmd({
        opcode: CommandOpcode.HOME,
        x: 0,
        y: 0,
        z: 0,
        e: 0,
        f: 3000,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: FeatureTypeCode.TRAVEL,
        layerIdx: curLayer,
      });
      curX = 0;
      curY = 0;
      curZ = 0;
      estimatedDurationSec += 4;
    } else if (cmd === 'G29' || cmd === 'BED_MESH_CALIBRATE') {
      pushCmd({
        opcode: CommandOpcode.AUTO_BED_LEVEL,
        x: 0,
        y: 0,
        z: 0,
        e: 0,
        f: 2400,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: FeatureTypeCode.TRAVEL,
        layerIdx: curLayer,
      });
      estimatedDurationSec += 12;
    } else if (cmd === 'G90' || cmd === 'G91') {
      relativePos = cmd === 'G91';
      pushCmd({
        opcode: CommandOpcode.SET_POSITIONING,
        x: relativePos ? 1 : 0,
        y: 0,
        z: 0,
        e: 0,
        f: 0,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    } else if (cmd === 'M82' || cmd === 'M83') {
      relativeE = cmd === 'M83';
      pushCmd({
        opcode: CommandOpcode.SET_EXTRUDER_MODE,
        x: 0,
        y: 0,
        z: 0,
        e: relativeE ? 1 : 0,
        f: 0,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    } else if (cmd === 'G92') {
      const pe = parseParam(raw, 'E');
      if (pe !== null) curE = pe;
      pushCmd({
        opcode: CommandOpcode.RESET_EXTRUDER,
        x: curX,
        y: curY,
        z: curZ,
        e: curE,
        f: 0,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    } else if (cmd === 'M104' || cmd === 'M109') {
      const s = parseParam(raw, 'S') ?? 0;
      curNozzleTemp = s;
      pushCmd({
        opcode: CommandOpcode.SET_NOZZLE_TEMP,
        x: curX,
        y: curY,
        z: curZ,
        e: 0,
        f: cmd === 'M109' ? 1 : 0,
        temp: s,
        fan: curFan,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    } else if (cmd === 'M140' || cmd === 'M190') {
      const s = parseParam(raw, 'S') ?? 0;
      curBedTemp = s;
      pushCmd({
        opcode: CommandOpcode.SET_BED_TEMP,
        x: curX,
        y: curY,
        z: curZ,
        e: 0,
        f: cmd === 'M190' ? 1 : 0,
        temp: s,
        fan: curFan,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    } else if (cmd === 'M106' || cmd === 'M107') {
      const s = cmd === 'M107' ? 0 : parseParam(raw, 'S') ?? 255;
      curFan = Math.max(0, Math.min(1, s <= 1 && s > 0 ? s : s / 255));
      pushCmd({
        opcode: CommandOpcode.SET_FAN_SPEED,
        x: curX,
        y: curY,
        z: curZ,
        e: 0,
        f: 0,
        temp: curNozzleTemp,
        fan: curFan,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    } else if (cmd === 'M84') {
      pushCmd({
        opcode: CommandOpcode.COOLDOWN_END,
        x: curX,
        y: curY,
        z: curZ,
        e: 0,
        f: 0,
        temp: curBedTemp,
        fan: 0,
        featureType: curFeature,
        layerIdx: curLayer,
      });
    }
  }

  return {
    count,
    opcodes: opcodes.subarray(0, count),
    payloads: payloads.subarray(0, count * CMD_PAYLOAD_STRIDE),
    totalLayers: maxLayer + 1,
    estimatedDurationSec,
    estimatedFilamentMm: totalExtrudedMm,
    dialect,
    boundsMm: Number.isFinite(minX) ? [minX, minY, minZ, maxX, maxY, maxZ] : [0, 0, 0, 0, 0, 0],
  };
}

export function buildGcodeTimeline(
  program: CompiledCommandBuffer,
  lineWidthMm = 0.44,
  layerHeightMm = 0.2,
): GcodeTimeline {
  const segments: TimelineSegment[] = [];
  const layerStartSegment = new Array<number>(Math.max(1, program.totalLayers)).fill(-1);
  const layerEndSegment = new Array<number>(Math.max(1, program.totalLayers)).fill(0);

  let cx = 0;
  let cy = 0;
  let cz = 0;
  let eCum = 0;
  let nozT = 0;
  let bedT = 0;

  for (let i = 0; i < program.count; i++) {
    const cmd = readCommand(program.opcodes, program.payloads, i);
    if (cmd.opcode === CommandOpcode.HOME) {
      cx = 0;
      cy = 0;
      cz = 0;
      continue;
    }
    if (cmd.opcode === CommandOpcode.SET_NOZZLE_TEMP) {
      nozT = cmd.temp;
      continue;
    }
    if (cmd.opcode === CommandOpcode.SET_BED_TEMP) {
      bedT = cmd.temp;
      continue;
    }
    if (cmd.opcode === CommandOpcode.MOVE_EXTRUSION || cmd.opcode === CommandOpcode.MOVE_RAPID) {
      if (cmd.e !== 0) {
        eCum += cmd.e;
      }
      const dist = Math.hypot(cmd.x - cx, cmd.y - cy, cmd.z - cz);
      if (dist > 0.015 && (cmd.e > 0 || cmd.featureType === FeatureTypeCode.TRAVEL)) {
        const segIdx = segments.length;
        const feat = cmd.e > 0 ? cmd.featureType : FeatureTypeCode.TRAVEL;
        const isSup = feat !== FeatureTypeCode.TRAVEL && isSupportOrAdhesionFeature(feat);
        segments.push({
          segIdx,
          cmdIdx: i,
          x0: cx,
          y0: cy,
          z0: Math.max(0, cz),
          x1: cmd.x,
          y1: cmd.y,
          z1: Math.max(0, cmd.z),
          widthMm: lineWidthMm,
          heightMm: layerHeightMm,
          featureType: feat,
          layerIdx: Math.max(0, Math.min(program.totalLayers - 1, cmd.layerIdx)),
          eCum,
          nozzleTempC: nozT,
          bedTempC: bedT,
          isSupportOrAdhesion: isSup,
        });
        const l = Math.max(0, Math.min(layerStartSegment.length - 1, cmd.layerIdx));
        if (layerStartSegment[l] === -1) {
          layerStartSegment[l] = segIdx;
        }
        layerEndSegment[l] = segIdx;
      }
      cx = cmd.x;
      cy = cmd.y;
      cz = cmd.z;
    }
  }

  // Compute monotonic prefix counts for O(1) forward/backward scrubbing without duplication
  const segLen = segments.length;
  const partCountAtSeg = new Uint32Array(segLen);
  const supportCountAtSeg = new Uint32Array(segLen);
  const travelCountAtSeg = new Uint32Array(segLen);
  let partTotal = 0;
  let supportTotal = 0;
  let actualSupportTotal = 0;
  let travelTotal = 0;

  for (let i = 0; i < segLen; i++) {
    const s = segments[i]!;
    if (s.featureType === FeatureTypeCode.TRAVEL) {
      travelTotal += 1;
    } else if (s.isSupportOrAdhesion) {
      supportTotal += 1;
      if (s.featureType === FeatureTypeCode.SUPPORT) {
        actualSupportTotal += 1;
      }
    } else {
      partTotal += 1;
    }
    partCountAtSeg[i] = partTotal;
    supportCountAtSeg[i] = supportTotal;
    travelCountAtSeg[i] = travelTotal;
  }

  // Forward-fill empty layer end indices so scrubbing any layer stays monotonic
  let lastValidEnd = 0;
  for (let l = 0; l < layerEndSegment.length; l++) {
    if (layerStartSegment[l] === -1) {
      layerStartSegment[l] = lastValidEnd;
      layerEndSegment[l] = lastValidEnd;
    } else {
      lastValidEnd = layerEndSegment[l]!;
    }
  }

  return {
    segments,
    layerStartSegment,
    layerEndSegment,
    partCountAtSeg,
    supportCountAtSeg,
    travelCountAtSeg,
    totalPartBeads: partTotal,
    totalSupportBeads: supportTotal,
    totalActualSupportBeads: actualSupportTotal,
  };
}

/**
 * Extracts preview BeadSegments across an entire compiled G-code buffer so
 * uploaded external `.gcode` files can be previewed cleanly before printing.
 */
export function buildPreviewBeadsFromProgram(
  program: CompiledCommandBuffer,
  lineWidthMm = 0.44,
  layerHeightMm = 0.2,
): BeadSegment[] {
  const beads: BeadSegment[] = [];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < program.count; i++) {
    const cmd = readCommand(program.opcodes, program.payloads, i);
    if (cmd.opcode === CommandOpcode.HOME) {
      cx = 0;
      cy = 0;
      cz = 0;
    } else if (cmd.opcode === CommandOpcode.MOVE_EXTRUSION || cmd.opcode === CommandOpcode.MOVE_RAPID) {
      const dist = Math.hypot(cmd.x - cx, cmd.y - cy, cmd.z - cz);
      if (dist > 0.02 && (cmd.e > 0 || cmd.featureType === FeatureTypeCode.TRAVEL)) {
        beads.push({
          x0: cx,
          y0: cy,
          z0: Math.max(0, cz),
          x1: cmd.x,
          y1: cmd.y,
          z1: Math.max(0, cmd.z),
          widthMm: lineWidthMm,
          heightMm: layerHeightMm,
          featureType: cmd.e > 0 ? cmd.featureType : FeatureTypeCode.TRAVEL,
          layerIdx: cmd.layerIdx,
          defectMetric: 0,
        });
      }
      cx = cmd.x;
      cy = cmd.y;
      cz = cmd.z;
    }
  }
  return beads;
}

/**
 * Translates X/Y moves of an uploaded G-code file to center its print bounding box on the bed.
 */
export function autoCenterGcodeToBed(
  gcode: string,
  boundsMm: [number, number, number, number, number, number],
  bedSizeX = 220,
  bedSizeY = 220,
): string {
  const cx = (boundsMm[0] + boundsMm[3]) * 0.5;
  const cy = (boundsMm[1] + boundsMm[4]) * 0.5;
  const shiftX = bedSizeX * 0.5 - cx;
  const shiftY = bedSizeY * 0.5 - cy;
  if (Math.abs(shiftX) < 0.05 && Math.abs(shiftY) < 0.05) return gcode;

  let relativePos = false;
  return gcode
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(';')) return line;
      const cmd = extractCommandToken(trimmed);
      if (cmd === 'G91') {
        relativePos = true;
        return line;
      }
      if (cmd === 'G90') {
        relativePos = false;
        return line;
      }
      if (relativePos || (cmd !== 'G0' && cmd !== 'G1' && cmd !== 'G2' && cmd !== 'G3')) {
        return line;
      }
      const commentIdx = line.indexOf(';');
      const codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
      const commentPart = commentIdx >= 0 ? line.slice(commentIdx) : '';
      const shifted = codePart
        .replace(/(\bX)([-+]?\d*\.?\d+)/i, (_, p, num) => `${p}${(Number.parseFloat(num) + shiftX).toFixed(3)}`)
        .replace(/(\bY)([-+]?\d*\.?\d+)/i, (_, p, num) => `${p}${(Number.parseFloat(num) + shiftY).toFixed(3)}`);
      return shifted + commentPart;
    })
    .join('\n');
}

/**
 * Generates a realistic calibration cube Marlin G-code program including
 * G28 homing, optional G29 probing, thermal wait, 2-pass prime line,
 * walls, and infill for Phase 2 standalone G-code execution tests.
 */
export function buildCalibrationTestGcode(opts: {
  nozzleTempC: number;
  bedTempC: number;
  fanPercent: number;
  autoLevel: boolean;
  retractionDistanceMm?: number;
  retractionSpeedMmS?: number;
  dualTower?: boolean;
  layers?: number;
  layerHeightMm?: number;
}): string {
  const layers = opts.layers ?? 12;
  const lh = opts.layerHeightMm ?? 0.2;
  const fanPwm = Math.round((opts.fanPercent / 100) * 255);
  const retractMm = opts.retractionDistanceMm ?? 5.0;
  const retractF = Math.round((opts.retractionSpeedMmS ?? 45) * 60);
  const lines: string[] = [
    '; 3D Printing Virtual Lab Calibration G-Code',
    'G90',
    'M82',
    `M140 S${opts.bedTempC}`,
    `M104 S${opts.nozzleTempC}`,
    'G28',
  ];
  if (opts.autoLevel) {
    lines.push('G29');
  }
  lines.push(
    `M190 S${opts.bedTempC}`,
    `M109 S${opts.nozzleTempC}`,
    'G92 E0',
    ';TYPE:PRIME',
    'G0 X10.0 Y20.0 Z0.30 F3600',
    'G1 X10.0 Y190.0 Z0.28 E12.0 F1500',
    'G0 X10.6 Y190.0 Z0.28 F3600',
    'G1 X10.6 Y20.0 Z0.28 E24.0 F1500',
    'G92 E0',
  );

  let e = 0;

  if (opts.dualTower) {
    for (let l = 0; l < layers; l++) {
      const z = Math.round((l + 1) * lh * 1000) / 1000;
      lines.push(`;LAYER:${l}`);
      if (l === 2) lines.push(`M106 S${fanPwm}`);
      const f = l === 0 ? 1500 : 3000;

      // Left tower [92..100, 105..115]
      lines.push(';TYPE:WALL-OUTER');
      lines.push(`G0 X92 Y105 Z${z} F7200`);
      for (const [tx, ty] of [
        [100, 105],
        [100, 115],
        [92, 115],
        [92, 105],
      ] as const) {
        e += 0.32;
        lines.push(`G1 X${tx} Y${ty} Z${z} E${e.toFixed(4)} F${f}`);
      }

      // Retract and travel across 20mm open gap to Right tower [120..128, 105..115]
      if (retractMm > 0) {
        e -= retractMm;
        lines.push(`G1 E${e.toFixed(4)} F${retractF}`);
      }
      lines.push(';TYPE:TRAVEL');
      lines.push(`G0 X120 Y105 Z${z} F9000`);
      if (retractMm > 0) {
        e += retractMm;
        lines.push(`G1 E${e.toFixed(4)} F${retractF}`);
      }

      lines.push(';TYPE:WALL-OUTER');
      for (const [tx, ty] of [
        [128, 105],
        [128, 115],
        [120, 115],
        [120, 105],
      ] as const) {
        e += 0.32;
        lines.push(`G1 X${tx} Y${ty} Z${z} E${e.toFixed(4)} F${f}`);
      }
    }
  } else {
    const x0 = 100;
    const y0 = 100;
    const x1 = 120;
    const y1 = 120;

    for (let l = 0; l < layers; l++) {
      const z = Math.round((l + 1) * lh * 1000) / 1000;
      lines.push(`;LAYER:${l}`);
      if (l === 2) lines.push(`M106 S${fanPwm}`);

      lines.push(';TYPE:WALL-OUTER');
      lines.push(`G0 X${x0} Y${y0} Z${z} F6000`);
      const segLen = 20;
      const de = segLen * 0.033;
      const f = l === 0 ? 1500 : 3000;
      e += de;
      lines.push(`G1 X${x1} Y${y0} Z${z} E${e.toFixed(4)} F${f}`);
      e += de;
      lines.push(`G1 X${x1} Y${y1} Z${z} E${e.toFixed(4)} F${f}`);
      e += de;
      lines.push(`G1 X${x0} Y${y1} Z${z} E${e.toFixed(4)} F${f}`);
      e += de;
      lines.push(`G1 X${x0} Y${y0} Z${z} E${e.toFixed(4)} F${f}`);

      lines.push(';TYPE:INFILL');
      for (let ix = x0 + 4; ix <= x1 - 4; ix += 4) {
        lines.push(`G0 X${ix} Y${y0 + 1} Z${z} F6000`);
        e += 18 * 0.033;
        lines.push(`G1 X${ix} Y${y1 - 1} Z${z} E${e.toFixed(4)} F${f}`);
      }
    }
  }

  lines.push('M104 S0', 'M140 S0', 'M107', 'G0 X10 Y210 Z40 F4000', 'M84');
  return lines.join('\n');
}
