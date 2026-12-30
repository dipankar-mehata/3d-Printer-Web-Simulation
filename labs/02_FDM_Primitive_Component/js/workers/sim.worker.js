import {
  FEATURE_CODE,
  LIFECYCLE,
  POLYMER_PROFILES,
  SLA_MATERIALS,
  SLS_MATERIALS,
} from '../core/constants.js';
import { clamp } from '../core/math-utils.js';

let plan = null;
let processType = 'fdm';
let playing = false;
let speedMultiplier = 10;
let lifecycleState = LIFECYCLE.IDLE;
let slicer = null;
let slsConfig = null;
let slaConfig = null;

let segIdx = 0;
let currentLayer = 0;
let simTimeSec = 0;
let nozzlePose = [110, 110, 12];
let ePos = 0;
let endstopFlags = 0;
let nozzleTemp = 24;
let nozzleTarget = 205;
let bedTemp = 24;
let bedTarget = 60;
let partTemp = 24;
let fanPercent = 100;
let heatBuildup = 0;
let maxHeatBuildup = 0;
let meltSeverity = 0;
let maxMeltSeverity = 0;
let bedMeshReady = false;
let activeFaults = [];

// Homing sequential trajectory (Z lift -> X=0 -> Y=0 -> Z=0)
let homingStage = 0;
let homingTimer = 0;

// SLS / SLA cycle state
let recoaterX = -132;
let recoaterAngle = 0;
let slsLastLayer = -1;
let slsRecoatProgress = 2; // 0->1: -X->+X sweep, 1->2: +X->-X return sweep, 2: laser sintering
let slsLayerStartIdx = 0;
let slsLayerEndIdx = 0;
let slsLayerActive = false;
let processStage = 0;
let processActiveFlag = 0;
let activeMaskLayer = -1;
let uvActive = false;
let slaStageTimer = 0;

function parseParam(line, letter) {
  const idx = line.search(new RegExp(`(?:^|\\s)${letter}[-+]?\\d`, 'i'));
  if (idx === -1) return null;
  const sub = line.slice(idx).trim();
  const num = Number.parseFloat(sub.slice(1));
  return Number.isFinite(num) ? num : null;
}

export function sanitizeGcodeToPlan(rawGcode) {
  const lines = String(rawGcode || '').split(/\r?\n/);
  let relPos = false;
  let relE = false;
  let x = 0;
  let y = 0;
  let z = 0;
  let e = 0;
  let f = 1800;
  let curLayer = 0;
  let lastZ = 0;
  let feat = FEATURE_CODE.WALL_OUTER;
  const segments = [];
  const layerStart = [];
  const layerEnd = [];
  let eCum = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    if (raw.startsWith(';')) {
      const up = raw.toUpperCase();
      if (up.startsWith(';LAYER:')) {
        const n = Number.parseInt(raw.slice(7), 10);
        if (Number.isFinite(n) && n >= 0) curLayer = n;
      } else if (up.startsWith(';TYPE:SUPPORT')) {
        feat = FEATURE_CODE.SUPPORT;
      } else if (up.startsWith(';TYPE:FILL') || up.startsWith(';TYPE:INFILL')) {
        feat = FEATURE_CODE.INFILL;
      } else if (up.startsWith(';TYPE:PRIME')) {
        feat = FEATURE_CODE.PRIME;
      } else if (up.startsWith(';TYPE:')) {
        feat = FEATURE_CODE.WALL_OUTER;
      }
      continue;
    }

    const code = raw.split(';')[0].trim();
    const cmd = code.split(/\s+/)[0]?.toUpperCase();
    if (cmd === 'G90') { relPos = false; continue; }
    if (cmd === 'G91') { relPos = true; continue; }
    if (cmd === 'M82') { relE = false; continue; }
    if (cmd === 'M83') { relE = true; continue; }
    if (cmd === 'G92') {
      const pe = parseParam(code, 'E');
      if (pe !== null) e = pe;
      continue;
    }
    if (cmd !== 'G0' && cmd !== 'G1') continue;

    const px = parseParam(code, 'X');
    const py = parseParam(code, 'Y');
    const pz = parseParam(code, 'Z');
    const pe = parseParam(code, 'E');
    const pf = parseParam(code, 'F');
    if (pf !== null && pf > 0) f = clamp(pf, 60, 18000);

    const nx = clamp(px === null ? x : relPos ? x + px : px, -20, 240);
    const ny = clamp(py === null ? y : relPos ? y + py : py, -20, 240);
    const nz = clamp(pz === null ? z : relPos ? z + pz : pz, -5, 260);
    const dE = pe === null ? 0 : relE ? pe : pe - e;
    const ne = pe === null ? e : relE ? e + dE : pe;
    const dist = Math.hypot(nx - x, ny - y, nz - z);

    if (dE > 0 && dist > 1e-4) {
      if (nz > lastZ + 0.04) {
        curLayer += 1;
        lastZ = nz;
      }
      eCum += Math.min(50, dE);
      const sIdx = segments.length;
      if (layerStart[curLayer] === undefined) layerStart[curLayer] = sIdx;
      layerEnd[curLayer] = sIdx;
      segments.push({
        x0: x, y0: y, z0: z, x1: nx, y1: ny, z1: nz,
        widthMm: 0.44, heightMm: 0.2, featureType: feat,
        layerIdx: curLayer, eCum,
        isSupportOrAdhesion: feat === FEATURE_CODE.SUPPORT || feat === FEATURE_CODE.PRIME,
      });
    }
    x = nx; y = ny; z = nz; e = ne;
  }

  const totalLayers = Math.max(layerEnd.length, segments.length > 0 ? curLayer + 1 : 0);
  const layerStartSegment = new Int32Array(totalLayers).fill(0);
  const layerEndSegment = new Int32Array(totalLayers).fill(0);
  const partCountAtSeg = new Uint32Array(segments.length);
  const supportCountAtSeg = new Uint32Array(segments.length);
  let pC = 0, sC = 0, supOnly = 0;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].isSupportOrAdhesion) {
      sC++;
      if (segments[i].featureType === FEATURE_CODE.SUPPORT) supOnly++;
    } else pC++;
    partCountAtSeg[i] = pC;
    supportCountAtSeg[i] = sC;
  }
  let last = 0;
  for (let l = 0; l < totalLayers; l++) {
    if (layerStart[l] !== undefined) {
      layerStartSegment[l] = layerStart[l];
      layerEndSegment[l] = layerEnd[l];
      last = layerEnd[l];
    } else {
      layerStartSegment[l] = last;
      layerEndSegment[l] = last;
    }
  }
  return {
    totalLayers,
    segments,
    layerStartSegment,
    layerEndSegment,
    partCountAtSeg,
    supportCountAtSeg,
    totalPartBeads: pC,
    totalSupportBeads: sC,
    totalActualSupportBeads: supOnly,
    treeBranches: [],
    estimatedDurationSec: Math.round(segments.length * 0.22),
    estimatedFilamentMm: Math.round(eCum),
    estimatedFilamentGrams: Math.round(eCum * 0.003 * 10) / 10,
    gcode: rawGcode,
  };
}

function stepThermalOde(dt) {
  const fFan = clamp(fanPercent / 100, 0, 1);
  const tAmb = 24;
  // Decoupled continuous ODE: runs even when fanPercent === 0% via natural convection hNat > 0
  const hNat = 0.08;
  const hFan = 0.14;
  const nozRate = hNat + hFan * 0.25;
  const dNoz = nozzleTarget > 0
    ? (nozzleTarget - nozzleTemp) * Math.min(1, dt * 1.45)
    : -(nozzleTemp - tAmb) * Math.min(1, dt * nozRate);
  nozzleTemp = clamp(nozzleTemp + dNoz, tAmb, 320);

  const dBed = bedTarget > 0
    ? (bedTarget - bedTemp) * Math.min(1, dt * 0.85)
    : -(bedTemp - tAmb) * Math.min(1, dt * (hNat * 0.6));
  bedTemp = clamp(bedTemp + dBed, tAmb, 145);

  const partCooling = hNat + hFan * fFan;
  const poly = POLYMER_PROFILES[slicer?.polymer] || POLYMER_PROFILES.PLA;
  const heatingInput = lifecycleState === LIFECYCLE.PRINTING ? 0.52 * (nozzleTemp - tAmb) : 0;
  partTemp = clamp(partTemp + (heatingInput - partCooling * (partTemp - tAmb)) * Math.min(1, dt * 0.35), tAmb, 240);

  if (lifecycleState === LIFECYCLE.PRINTING && processType === 'fdm') {
    if (fanPercent === 0 && poly.id === 'PLA' && currentLayer >= 1) {
      heatBuildup = clamp(heatBuildup + dt * 0.08, 0, 1);
    } else {
      heatBuildup = clamp(heatBuildup - dt * 0.15, 0, 1);
    }
    maxHeatBuildup = Math.max(maxHeatBuildup, heatBuildup);

    const isOverNoz = nozzleTarget > 0 && nozzleTemp > poly.overheatNozzleTemp;
    const isOverBed = bedTarget > 0 && bedTemp > poly.overheatBedTemp;
    if (isOverNoz || isOverBed) {
      meltSeverity = clamp(meltSeverity + dt * 0.16, 0, 1);
    } else {
      meltSeverity = clamp(meltSeverity - dt * 0.25, 0, 1);
    }
    maxMeltSeverity = Math.max(maxMeltSeverity, meltSeverity);

    const faults = [];
    if (isOverNoz) faults.push('overheat_nozzle');
    if (isOverBed) faults.push('overheat_bed');
    if (heatBuildup > 0.2) faults.push('heat_buildup');
    if (nozzleTarget > 0 && nozzleTarget < poly.minMeltNozzleTemp) faults.push('under_melt');
    activeFaults = faults;
  } else {
    activeFaults = [];
    heatBuildup = clamp(heatBuildup - dt * 0.3, 0, 1);
    meltSeverity = clamp(meltSeverity - dt * 0.3, 0, 1);
  }
}

function stepSim(realDt) {
  const dt = Math.min(0.05, Math.max(0.001, realDt));
  const simDt = dt * speedMultiplier;
  simTimeSec += dt;

  // Always integrate thermal ODE continuously (including fan === 0% and idle/cooldown)
  stepThermalOde(dt * Math.max(1, Math.min(8, speedMultiplier * 0.4)));

  if (lifecycleState === LIFECYCLE.HOMING) {
    homingTimer += dt;
    const speed = 135 * dt;
    if (homingStage === 0) {
      nozzlePose[2] = Math.min(18, nozzlePose[2] + speed * 0.5);
      if (nozzlePose[2] >= 17.5 || homingTimer > 0.35) { homingStage = 1; homingTimer = 0; }
    } else if (homingStage === 1) {
      nozzlePose[0] = Math.max(0, nozzlePose[0] - speed);
      if (nozzlePose[0] <= 0.1) { endstopFlags |= 1; homingStage = 2; }
    } else if (homingStage === 2) {
      nozzlePose[1] = Math.max(0, nozzlePose[1] - speed);
      if (nozzlePose[1] <= 0.1) { endstopFlags |= 2; homingStage = 3; }
    } else {
      nozzlePose[2] = Math.max(0, nozzlePose[2] - speed * 0.6);
      if (nozzlePose[2] <= 0.1) {
        endstopFlags |= 4;
        lifecycleState = LIFECYCLE.IDLE;
        playing = false;
      }
    }
    return;
  }

  if (lifecycleState === LIFECYCLE.PROBING) {
    homingTimer += dt;
    nozzlePose[0] = 40 + ((Math.floor(homingTimer * 4) % 5) * 35);
    nozzlePose[1] = 40 + ((Math.floor(homingTimer * 0.8) % 5) * 35);
    nozzlePose[2] = 4 + Math.abs(Math.sin(homingTimer * 12)) * 8;
    if (homingTimer > 1.8) {
      bedMeshReady = true;
      lifecycleState = LIFECYCLE.IDLE;
      playing = false;
    }
    return;
  }

  if (!playing || !plan || plan.segments.length === 0) {
    uvActive = processType === 'sla' && Boolean(slaConfig?.uvTestActive);
    processActiveFlag = 0;
    return;
  }

  if (lifecycleState !== LIFECYCLE.PRINTING) {
    lifecycleState = LIFECYCLE.PRINTING;
  }

  if (processType === 'sls') {
    const curSeg = plan.segments[Math.min(plan.segments.length - 1, segIdx)];
    const curSegLayer = curSeg?.layerIdx ?? currentLayer;
    if (curSegLayer !== slsLastLayer && slsRecoatProgress >= 2) {
      // Begin full unbroken layer cycle: step bed down, sweep -X->+X, sweep +X->-X, then trace full slice
      slsLastLayer = curSegLayer;
      slsRecoatProgress = 0;
      recoaterX = -132;
      slsLayerStartIdx = plan.layerStartSegment[curSegLayer] ?? segIdx;
      slsLayerEndIdx = plan.layerEndSegment[curSegLayer] ?? segIdx;
      slsLayerActive = false;
      nozzlePose[2] = (curSegLayer + 1) * (slicer?.layerHeightMm || 0.2);
    }
    if (slsRecoatProgress < 2) {
      processStage = 2;
      processActiveFlag = 0;
      const rate = clamp((slsConfig?.recoaterSpeedMmS || 140) / 110, 0.9, 2.0) * Math.min(2.5, Math.max(1, speedMultiplier * 0.12));
      slsRecoatProgress = Math.min(2, slsRecoatProgress + dt * rate);
      if (slsRecoatProgress <= 1) {
        recoaterX = -132 + slsRecoatProgress * 264; // continuous -X -> +X
      } else {
        recoaterX = 132 - (slsRecoatProgress - 1) * 264; // continuous +X -> -X
      }
      recoaterAngle = 0;
    } else {
      // Non-skipping sequential laser trace across every segment of the current layer
      processStage = 3;
      processActiveFlag = 1;
      slsLayerActive = true;
      const stepSegs = Math.max(1, Math.min(8, Math.ceil(speedMultiplier * 0.12)));
      const nextIdx = Math.min(plan.segments.length, Math.min(slsLayerEndIdx + 1, segIdx + stepSegs));
      segIdx = nextIdx;
      const s = plan.segments[Math.min(plan.segments.length - 1, Math.max(0, segIdx - 1))];
      if (s) {
        nozzlePose = [s.x1, s.y1, (s.layerIdx + 1) * (slicer?.layerHeightMm || 0.2)];
        currentLayer = s.layerIdx + 1;
        ePos = s.eCum;
      }
      void slsLayerStartIdx;
      void slsLayerActive;
    }
  } else if (processType === 'sla') {
    const layerIdx = Math.max(0, Math.min(plan.totalLayers - 1, currentLayer));
    slaStageTimer += simDt * 0.12;
    activeMaskLayer = layerIdx;
    if (slaStageTimer < 0.4) {
      processStage = 1; // submerge
      uvActive = false;
      nozzlePose[2] = Math.max(0.5, (layerIdx + 1) * (slicer?.layerHeightMm || 0.2) + 0.6);
    } else if (slaStageTimer < 1.1) {
      processStage = 2; // UV expose
      uvActive = true;
      nozzlePose[2] = Math.max(0.5, (layerIdx + 1) * (slicer?.layerHeightMm || 0.2) + 0.3);
    } else if (slaStageTimer < 1.5) {
      processStage = 3; // peel lift
      uvActive = false;
      nozzlePose[2] = Math.min(200, (layerIdx + 1) * (slicer?.layerHeightMm || 0.2) + (slaConfig?.liftHeightMm || 6));
    } else {
      slaStageTimer = 0;
      segIdx = (plan.layerEndSegment[layerIdx] ?? segIdx) + 1;
      currentLayer = layerIdx + 1;
      const s = plan.segments[Math.min(plan.segments.length - 1, segIdx - 1)];
      if (s) ePos = s.eCum;
    }
  } else {
    // Non-skipping FDM sequential layer/segment trace — never jump past a layer!
    const curL = plan.segments[Math.min(plan.segments.length - 1, segIdx)]?.layerIdx ?? 0;
    const layerEnd = plan.layerEndSegment[curL] ?? (plan.segments.length - 1);
    const adv = Math.max(1, Math.min(8, Math.ceil(speedMultiplier * 0.14)));
    segIdx = Math.min(plan.segments.length, Math.min(layerEnd + 1, segIdx + adv));
    const s = plan.segments[Math.min(plan.segments.length - 1, Math.max(0, segIdx - 1))];
    if (s) {
      nozzlePose = [s.x1, s.y1, s.z1];
      currentLayer = s.layerIdx + 1;
      ePos = s.eCum;
      processActiveFlag = 1;
    }
  }

  if (segIdx >= plan.segments.length) {
    segIdx = plan.segments.length;
    currentLayer = plan.totalLayers;
    playing = false;
    uvActive = false;
    processActiveFlag = 0;
    nozzleTarget = 0;
    bedTarget = 0;
    activeFaults = [];
    heatBuildup = 0;
    meltSeverity = 0;
    lifecycleState = LIFECYCLE.COMPLETED;
  }
}

setInterval(() => {
  stepSim(1 / 30);
  self.postMessage({
    type: 'SIM_TICK',
    state: {
      lifecycleState,
      processStage,
      processActiveFlag,
      currentLayer,
      totalLayers: plan?.totalLayers || 0,
      currentSegmentIdx: segIdx,
      simTimeSec,
      nozzlePoseMm: nozzlePose,
      nozzleTempActual: nozzleTemp,
      nozzleTempTarget: nozzleTarget,
      bedTempActual: bedTemp,
      bedTempTarget: bedTarget,
      partTempC: partTemp,
      fanPercent,
      fanRpm: fanPercent * 24,
      ePosMm: ePos,
      endstopFlags,
      recoaterXMm: recoaterX,
      recoaterAngle,
      activeMaskLayer,
      uvActive,
      warpSeverity: heatBuildup * 0.35,
      sagSeverity: heatBuildup * 0.65,
      meltSeverity,
      heatBuildupSeverity: heatBuildup,
      maxMeltSeverityRecorded: maxMeltSeverity,
      maxHeatBuildupRecorded: maxHeatBuildup,
      volumetricFlowMm3S: lifecycleState === LIFECYCLE.PRINTING ? 4.2 + (speedMultiplier / 100) * 6 : 0,
      activeFaults,
      bedMeshReady,
    },
  });
}, 33);

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'LOAD_PLAN') {
    plan = msg.plan;
    segIdx = 0;
    currentLayer = 0;
    playing = false;
    lifecycleState = LIFECYCLE.IDLE;
    heatBuildup = 0;
    maxHeatBuildup = 0;
    meltSeverity = 0;
    maxMeltSeverity = 0;
    activeFaults = [];
    if (msg.slicer) {
      slicer = msg.slicer;
      nozzleTarget = msg.slicer.nozzleTempC;
      bedTarget = msg.slicer.bedTempC;
      fanPercent = msg.slicer.fanPercent;
    }
    return;
  }
  if (msg.type === 'LOAD_CUSTOM_GCODE') {
    const compiled = sanitizeGcodeToPlan(msg.gcode);
    if (compiled.segments.length === 0) {
      self.postMessage({ type: 'GCODE_ERROR', message: 'Invalid or empty G-code: zero printable moves found.' });
      return;
    }
    plan = compiled;
    segIdx = 0;
    currentLayer = 0;
    lifecycleState = LIFECYCLE.IDLE;
    self.postMessage({ type: 'CUSTOM_GCODE_LOADED', plan: compiled });
    return;
  }
  if (msg.type === 'PLAYBACK') {
    playing = Boolean(msg.playing);
    if (Number.isFinite(msg.speedMultiplier)) speedMultiplier = msg.speedMultiplier;
    if (playing && lifecycleState === LIFECYCLE.IDLE && plan?.segments.length > 0) {
      nozzleTarget = slicer?.nozzleTempC ?? 205;
      bedTarget = slicer?.bedTempC ?? 60;
      lifecycleState = LIFECYCLE.PRINTING;
    } else if (!playing && lifecycleState === LIFECYCLE.PRINTING) {
      lifecycleState = LIFECYCLE.PAUSED;
    }
    return;
  }
  if (msg.type === 'SCRUB_LAYER') {
    if (!plan || plan.totalLayers === 0) return;
    const targetL = clamp(msg.layer, 0, plan.totalLayers);
    currentLayer = targetL;
    if (targetL === 0) {
      segIdx = 0;
      ePos = 0;
    } else {
      const endIdx = plan.layerEndSegment[targetL - 1] ?? 0;
      segIdx = endIdx + 1;
      const s = plan.segments[endIdx];
      if (s) {
        nozzlePose = [s.x1, s.y1, s.z1];
        ePos = s.eCum;
      }
    }
    activeMaskLayer = Math.max(0, targetL - 1);
    return;
  }
  if (msg.type === 'SET_CONFIG') {
    if (msg.processType) processType = msg.processType;
    if (msg.slicer) {
      slicer = msg.slicer;
      nozzleTarget = msg.slicer.nozzleTempC;
      bedTarget = msg.slicer.bedTempC;
      fanPercent = msg.slicer.fanPercent;
    }
    if (msg.slsConfig) slsConfig = msg.slsConfig;
    if (msg.slaConfig) slaConfig = msg.slaConfig;
    return;
  }
  if (msg.type === 'RUN_CALIBRATION') {
    if (msg.mode === 'home') {
      lifecycleState = LIFECYCLE.HOMING;
      homingStage = 0;
      homingTimer = 0;
      endstopFlags = 0;
      playing = false;
    } else if (msg.mode === 'g29_probe') {
      lifecycleState = LIFECYCLE.PROBING;
      homingTimer = 0;
      playing = false;
    }
    return;
  }
  if (msg.type === 'JOG') {
    const idx = msg.axis === 'X' ? 0 : msg.axis === 'Y' ? 1 : 2;
    if (msg.axis === 'E') ePos += msg.deltaMm;
    else nozzlePose[idx] = clamp(nozzlePose[idx] + msg.deltaMm, 0, idx === 2 ? 250 : 220);
    return;
  }
  if (msg.type === 'RESET') {
    playing = false;
    segIdx = 0;
    currentLayer = 0;
    lifecycleState = LIFECYCLE.IDLE;
    activeFaults = [];
    heatBuildup = 0;
    meltSeverity = 0;
    maxHeatBuildup = 0;
    maxMeltSeverity = 0;
    nozzlePose = [110, 110, 12];
    slsLastLayer = -1;
    slsRecoatProgress = 2;
    slsLayerActive = false;
    recoaterX = -132;
  }
};
