import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'docs', 'deliverables');
fs.mkdirSync(outDir, { recursive: true });

const SOURCE_ROOTS = [
  'packages/protocol/src',
  'crates/slicer-wasm/src',
  'apps/web/src',
  'packages/kb-pipeline/scripts',
  'packages/kb-pipeline/src',
];

function collectSourceFiles(relDir) {
  const absDir = path.join(rootDir, relDir);
  if (!fs.existsSync(absDir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const rel = path.join(relDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'pkg' || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      results.push(...collectSourceFiles(rel));
    } else if (/\.(ts|tsx|rs|mjs|css|d\.ts)$/.test(entry.name)) {
      results.push(rel);
    }
  }
  return results.sort();
}

const FILE_SUMMARIES = {
  'packages/protocol/src/index.ts': 'Barrel re-exporting types, binary command ring buffer, SharedArrayBuffer layout, and worker RPC contracts.',
  'packages/protocol/src/types.ts': 'Canonical TypeScript domain types for FDM/SLS/SLA processes, PLA/PETG/ABS minMeltNozzleTemp guards, SLS alloys, SLA 405nm resins, and lab scenarios.',
  'packages/protocol/src/commands.ts': 'Binary G-code command ring buffer (Uint8Array opcodes + Float32Array 10-float payloads) and GcodeTimeline/TimelineSegment definitions.',
  'packages/protocol/src/sab.ts': 'SharedArrayBuffer atomic header slots, 40-slot 60Hz multi-process telemetry layout, bed mesh, and packed bead ring buffer.',
  'packages/protocol/src/rpc.ts': 'Typed postMessage request/response unions for slicer.worker.ts, sim.worker.ts, and ai.worker.ts.',
  'packages/protocol/src/protocol.test.ts': 'Unit tests verifying lossless command packing, SharedArrayBuffer telemetry/bead ring reads, and polymer Tg constants.',
  'crates/slicer-wasm/src/lib.rs': 'wasm-bindgen entry point orchestrating mesh repair, contour slicing, grounded organic tree supports, toolpath planning, and streaming 10-layer batches.',
  'crates/slicer-wasm/src/mesh_repair.rs': 'Watertightness half-edge check, degenerate triangle removal, minZ=0 bed alignment, and overhang area ratio.',
  'crates/slicer-wasm/src/contour_slicer.rs': 'O(N + K) edge-bucket Z-plane triangle intersection and quantized closed-loop contour chaining.',
  'crates/slicer-wasm/src/tree_support.rs': 'Vanek/Rahm organic tree support & standard column generator grounded cleanly at z=0 with 1x layerHeight Z-gap.',
  'crates/slicer-wasm/src/toolpath_planner.rs': 'Clipper2 inward perimeter offsetting and pattern-accurate Grid, Honeycomb, and Gyroid infill with Infill Angle rotation.',
  'crates/slicer-wasm/src/gcode_emitter.rs': 'Marlin/Klipper G-code emitter with ;LAYER: and ;TYPE: tags and stadium-bead volumetric E-extrusion math.',
  'apps/web/src/main.tsx': 'React 19 strict-mode root mount importing index.css and App.',
  'apps/web/src/App.tsx': 'Root application component rendering WorkspaceShell (WASM runs inside slicer.worker.ts).',
  'apps/web/src/App.test.ts': 'Smoke test verifying @lab/protocol defaults and SharedArrayBuffer byte-length computation.',
  'apps/web/src/index.css': 'Tailwind CSS v4 entrypoint defining Light & Dark monochromatic semantic tokens, overscroll lock, and 44x44px touch targets.',
  'apps/web/src/app/WorkspaceShell.tsx': 'Zero-overlap dual-viewport flex shell hosting CommandBar, ModelStudioPane, ViewportPane, freely draggable bounded PiP, and docked/sheet right panels.',
  'apps/web/src/store/useLabStore.ts': 'Zustand store managing dual viewports, customObjects[] with 30-step Undo/Redo & CSG bake, slicer/machine state, auto-dismissing End Analysis state, and transientTelemetry.',
  'apps/web/src/utils/floatingDrag.ts': 'Unified GPU-accelerated Pointer Events hook (useFloatingDrag) with dynamic header clearance (getSafeMinTopPx) and viewport clamping.',
  'apps/web/src/components/CommandBar.tsx': 'Single-row responsive top header with Lab selector, 1->2->3 workflow pill, Telemetry & AI drawer triggers, Tutorial, Light/Dark toggle, Upload, Print, and Export.',
  'apps/web/src/components/ModelStudioPane.tsx': 'Viewport A (3D Model & Slicer Studio): Default/Create/Import source modes, reactive Layer Height/Infill/Supports sliders, layer preview scrubber, and Send G-Code handoff.',
  'apps/web/src/components/MultiObjectCreatorPanel.tsx': 'Multi-object 3D model builder UI with hierarchy list, 10 parametric shapes, Transform gizmo shortcuts (W/E/R), Solid/Hole CSG booleans, Undo/Redo, and STL export.',
  'apps/web/src/components/ViewportPane.tsx': 'Viewport B (3D Printer Simulation): real-time machine calibration tabs, fan-off thermal warning banner, live bead deposition, bug-free layer scrubbing, and Post-Print bar.',
  'apps/web/src/components/FinishPage.tsx': 'Real-data End Result Analysis card featuring Cut (x) dismiss, Float/Dock draggable mode, auto-dismiss on view changes, support cleanup, and JSON/G-code export.',
  'apps/web/src/components/TelemetryDrawer.tsx': 'Zero-overlap right Telemetry, Diagnostics & Guided Labs 1-6 drawer (in-flow desktop flex column, z-40 mobile sheet).',
  'apps/web/src/components/TelemetryChart.tsx': 'uPlot Canvas-2D 60Hz rolling time-series chart (Nozzle, Bed, Part °C) dynamically themed for Light & Dark modes.',
  'apps/web/src/components/ChatbotDrawer.tsx': 'Slide-over/docked AI Lab Assistant drawer with read-only telemetry context pills, 3-tier selector, and clickable KB citations.',
  'apps/web/src/components/TutorialOverlay.tsx': 'First-run interactive onboarding spotlight with backdrop cutouts, step persistence, and Skip/Reopen controls.',
  'apps/web/src/components/StorageModal.tsx': 'OPFS/Cache API storage inspector with SHA-256 static asset integrity verification and one-click cache clear.',
  'apps/web/src/viewport/ViewportScene.ts': 'Three.js WebGPURenderer + WebGL2 fallback printer scene with mobile DPR cap, Light/Dark lighting sync, context-loss recovery, and post-print animations.',
  'apps/web/src/viewport/ModelStudioScene.ts': 'Interactive Model Studio Three.js scene supporting click-to-select raycasting, snap TransformControls, overhang shading, and STL/toolpath/support previews.',
  'apps/web/src/viewport/ParametricModelCreator.ts': 'Clean-room Z-up watertight generator for 10 parametric shapes plus manifold-3d WASM Solid/Hole boolean assembly and CSG baking.',
  'apps/web/src/viewport/ParametricModelCreator.test.ts': 'Unit tests verifying watertight box/tube extrusion, manifold-3d WASM hollow CSG hole subtraction, and binary STL roundtrip.',
  'apps/web/src/components/PartInspectorTooltip.tsx': 'Translucent edge-clamped 7-second hover part inspector modal showing FDM/SLS/SLA assembly name, uses, and print impact.',
  'apps/web/src/viewport/partHoverTracker.ts': 'Continuous >7000ms same-part hover dwell state machine with pointer leave, orbit, and dismissal reset.',
  'apps/web/src/viewport/partHoverTracker.test.ts': 'Unit tests verifying strict >7000ms dwell gating and reset behavior.',
  'apps/web/src/viewport/SlsPrinterRig.ts': 'Articulated SLS powder chamber with Z build piston, side hopper/overflow, X-Y galvo scanning mirror, laser beam, and counter-rotating recoater roller.',
  'apps/web/src/viewport/SlaPrinterRig.ts': 'Articulated MSLA 405nm UV resin rig with toggleable amber hood, resin vat + FEP, live 2D cross-section LCD mask projection, and inverted Z build plate.',
  'apps/web/src/viewport/SupportShatterEffect.ts': 'Single-InstancedMesh glass-shatter support removal animation with fracture flash, radial velocity, -9.81 m/s2 gravity, floor bounce, fade, and disposal.',
  'apps/web/src/viewport/FinishPostProcessStage.ts': 'Printer-free Finish Stage inspection plinth plus SLS powder dust clearing, SLA IPA Wash Tank bubbles, and 405nm UV Curing Chamber animations.',
  'apps/web/src/workers/slsSimKernel.ts': 'Layer-by-layer SLS simulation kernel driving Z piston indexing, cylindrical recoater sweep, and X-Y laser sintering.',
  'apps/web/src/workers/slaSimKernel.ts': 'Layer-by-layer inverted SLA simulation kernel driving vat submersion, 2D slice LCD UV exposure, and peel lift cycles.',
  'apps/web/src/diagnostics/analysisEngine.ts': 'Real-life calibrated engineering analyzer computing Material Used, Time, Tensile Strength (MPa), Surface Finish (Ra um), and Print Quality across FDM/SLS/SLA.',
  'apps/web/src/diagnostics/analysisEngine.test.ts': 'Unit tests verifying MPa, Ra, and Print Quality responsiveness to density, layer height, SLS dust clear, and SLA IPA+UV post-cure.',
  'apps/web/src/viewport/PrinterRig.ts': 'Articulated X-bed / Y-Z head Cartesian FDM digital twin with 4 elongating/compressing corner leveling screws, springs, knurled knobs, LCD, PTFE, and part metadata.',
  'apps/web/src/viewport/studioBridge.ts': 'Shared reactive handle syncing sliced STL layers, per-segment G-code timeline, and live support trees between Viewport A and Viewport B.',
  'apps/web/src/viewport/ExtrusionPool.ts': 'Chunked BufferGeometry extrusion pools (ExtrusionPool + SupportExtrusionPool) with TSL cooling sheen, defect shaders, and O(1) drawRange scrubbing.',
  'apps/web/src/viewport/ExtrusionPool.test.ts': 'Unit tests verifying 55,000+ bead packing (<15 slabs), 4-gon LOD switch, and non-duplicating forward/backward timeline scrubbing.',
  'apps/web/src/viewport/SupportTreeMesh.ts': 'Progressive organic tree support branch mesh builder with dynamic capacity growth from 1,024 to 32,768 segments.',
  'apps/web/src/viewport/DefectShaders.ts': 'TSL node material evaluating real-time overhang mask n.(0,0,-1) > cos(theta_crit) and warping/sagging vertex displacements.',
  'apps/web/src/viewport/ModelLoaders.ts': 'STL, OBJ, 3MF (fflate), and GLB loaders, three-mesh-bvh spatial index, Lay Flat on Face solver, and printer-space buffer extractor.',
  'apps/web/src/viewport/ModelLoaders.test.ts': 'Unit tests for STL parsing, overhang ratio sensitivity, Lay Flat orientation, and Z-up buffer extraction.',
  'apps/web/src/workers/slicer.worker.ts': 'Web Worker running crates/slicer-wasm with monotonic jobId cancellation and 10-layer progressive batch streaming.',
  'apps/web/src/workers/slicerBridge.ts': 'Main-thread RPC bridge to slicer.worker.ts with zero-copy Transferable buffers and stale jobId cancellation.',
  'apps/web/src/workers/gcodeCompiler.ts': 'Multi-dialect G-code parser (Marlin/Klipper/Cura/Prusa/Orca/Bambu), G2/G3 arc subdivision, timeline builder, and bed auto-centering.',
  'apps/web/src/workers/simEngine.ts': 'Fixed-timestep (1/120 s) FDM physics engine with continuous natural+forced convection ODE, partTempC heat buildup, and failure physics.',
  'apps/web/src/workers/simEngine.test.ts': 'Unit tests verifying G28/G29/thermal ramp, natural convection cooling at 0% fan, heat buildup fault, and deterministic scrubbing.',
  'apps/web/src/workers/sim.worker.ts': 'Dedicated simulation Web Worker writing 60Hz telemetry and bead rings to SharedArrayBuffer or Transferable batches.',
  'apps/web/src/workers/simBridge.ts': 'Main-thread bridge to sim.worker.ts handling SAB/Transferable polling, scrubEpoch filtering, and transientTelemetry updates.',
  'apps/web/src/workers/guardrailEngine.ts': '4-layer AI guardrail engine: injection/domain gate, sanitized XML telemetry, constrained JSON prompt, and citation verifier.',
  'apps/web/src/workers/guardrailEngine.test.ts': 'Unit tests verifying injection/off-topic blocking, XML sanitization, extractive advisor, and citation verification.',
  'apps/web/src/workers/ai.worker.ts': 'AI Web Worker loading Orama hybrid index + bge-small-en-v1.5 embeddings and running Tier 1 WebLLM / Tier 2 wllama / Tier 3 Extractive RAG.',
  'apps/web/src/workers/aiBridge.ts': 'Main-thread bridge to ai.worker.ts.',
  'apps/web/src/diagnostics/labEvaluator.ts': 'Deterministic auto-grader evaluating objective checklists for Sandbox + Labs 1 through 6.',
  'apps/web/src/diagnostics/labEvaluator.test.ts': 'Unit tests verifying deterministic pass/fail criteria across Labs 1-6.',
  'apps/web/src/storage/opfsManager.ts': 'OPFS + Cache API + SHA-256 verification and clear-cache utilities.',
  'packages/kb-pipeline/scripts/build_index.mjs': 'Offline script chunking Markdown corpus and generating kb-index.orama.json and kb-centroids.json with bge-small-en-v1.5.',
  'packages/kb-pipeline/scripts/eval_guardrails.mjs': '160-prompt red-team benchmark evaluator verifying >=98% block rate and >=98% in-domain recall.',
  'packages/kb-pipeline/src/kb.test.ts': 'Vitest suite enforcing KB size <25 MiB, >=400 chunks, and >=98% guardrail benchmark accuracy.',
};

function summarizeFileBlocks(relPath, content) {
  const lines = content.split(/\r?\n/);
  const totalLines = lines.length;
  const blocks = [];
  const declRe = /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const|pub\s+fn|pub\s+struct|pub\s+enum|fn|struct|enum)\s+([A-Za-z0-9_]+)/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(declRe);
    if (m) {
      blocks.push({ line: i + 1, name: m[1], preview: lines[i].trim().slice(0, 96) });
    }
  }
  return { totalLines, blocks };
}

const FLOWCHARTS = [
  {
    title: 'Flowchart 1: Dual-Viewport End-to-End User Lifecycle',
    ascii: `+----------------------------------+     +----------------------------------+
| Viewport A: 3D Model Studio      | --> | Send G-Code -> Viewport B Sim    |
| Default / Create CSG / Import    |     | G28 -> G29 -> Heat -> Prime      |
| Reactive WASM Slice + Supports   |     | Continuous Bead + Tree Deposition|
+----------------------------------+     +----------------------------------+
                                                           |
                                                           v
+----------------------------------+     +----------------------------------+
| Reset / Remove Part & Print New  | <-- | 3. Finish: End Result Analysis   |
| (Auto-dismiss Analysis on View)  |     | Float / Dock / Cut (x) / Cleanup |
+----------------------------------+     +----------------------------------+`,
  },
  {
    title: 'Flowchart 2: Multi-Object CSG & Real-Time Reactive Slicing',
    ascii: `Side-Panel Slider / Multi-Object CSG Edit (0ms toggle / 120ms slider debounce)
   |
   +--> ParametricModelCreator.ts (manifold-3d WASM Solid Union - Hole Subtract)
   +--> Increment monotonic sliceJobId (cancel stale in-flight job)
   +--> Immediate 60fps GPU overhang mask update (DefectShaders.ts)
   +--> slicer.worker.ts (Rust/WASM) streams 10-layer batches
           |
           +--> SupportTreeMesh + layer contours + ETA/filament mass
           +--> Send G-Code -> compileGcodeTimeline -> sim.worker`,
  },
  {
    title: 'Flowchart 3: Deterministic Layer Scrubber State Machine',
    ascii: `scrubToLayer(targetLayer, ++scrubEpoch)
   |
   +--> Lookup layerEndSegment[targetLayer - 1] -> targetSegIdx
   |
   +--> Forward (target > current):
   |      Reveal ALL segments [0 .. targetSegIdx] via drawRange
   |      (Zero floating gaps; every intermediate layer is solid)
   |
   +--> Backward (target < current):
   |      Clamp drawRange back to partCountAtSeg[targetSegIdx]
   |      Reset sim cursor = targetSeg.cmdIdx + 1, ePos = targetSeg.eCum
   |      (Zero buffer append, zero overwriting, zero duplication)
   |
   +--> Sync PrinterRig (X, Y, Z, leadscrews, PTFE, spool) to targetSeg`,
  },
  {
    title: 'Flowchart 4: Continuous Natural+Forced Convection & 5 Failure Modes',
    ascii: `Fixed-Timestep Loop (dt = 1/120s * 1x..100x, runs even at 0% fan)
   |-- dT/dt = (P_PID - (h_nat + h_fan * f_fan) * (T - T_amb)) / C_th
   |-- Part layer heat buildup tracker (partTempC vs Tg, especially PLA @ 0% fan)
   |-- Trapezoidal Lookahead + Volumetric Flow Q = w * h * v
   |
   +--> [1] Bed Adhesion / Spaghetti: zOffset > 0.14mm or unheated/unleveled
   +--> [2] Corner Warping: ABS/PETG bedTemp < Tg - 15C + high fan
   +--> [3] Stringing / Oozing: retraction < 2.5mm + high nozzleTemp
   +--> [4] Overhang Sagging: overhangRatio > 0.08 without supports
   +--> [5] Thermal Heat Buildup / Overheating: 0% fan PLA buildup or > safety max`,
  },
  {
    title: 'Flowchart 5: 4-Layer Guardrailed Hybrid RAG & 3-Tier AI Ladder',
    ascii: `User Query -> [Layer 1] Regex Injection + bge-small-en-v1.5 Cosine >= 0.38
                 |-- Blocked --> Deterministic Refusal (LLM not invoked)
                 v Allowed
              [Layer 2] Inject <lab_telemetry readonly="true"> XML
                 v
              [Layer 3] Tier 1 WebLLM -> Tier 2 wllama -> Tier 3 Extractive RAG
                 v
              [Layer 4] Verify JSON + every cited chunk_id in top-k
                 |-- Invalid --> Deterministic Extractive Fallback`,
  },
];

function buildPlainTextDoc(fileEntries) {
  const lines = [];
  lines.push('================================================================================');
  lines.push('ZERO-COST, OPEN-SOURCE 3D PRINTING (FDM) VIRTUAL LAB');
  lines.push('COMPLETE SYSTEM ARCHITECTURE, ALGORITHMS & LINE-BY-LINE CODE DOCUMENTATION');
  lines.push('================================================================================');
  lines.push('');
  lines.push('1. PROJECT OVERVIEW & PLAIN-ENGLISH WORKING GUIDE');
  lines.push('--------------------------------------------------------------------------------');
  lines.push('The 3D Printing Virtual Lab is a 100% client-side, local-first Multi-Process (FDM,');
  lines.push('SLS, SLA) 3D printing studio, Rust/WASM slicer, physics simulator, and AI tutor');
  lines.push('at $0/month server compute cost via Cloudflare Pages in Light & Dark modes.');
  lines.push('1) Prepare (Viewport A): Pick FDM (PLA/PETG/ABS), SLS (PA12/AlSi10Mg/Ti6Al4V),');
  lines.push('   or SLA (Standard/Tough/High-Temp UV Resin). Select Default models, build');
  lines.push('   Solid/Hole CSG assemblies in Create, or Import multi-100k STL/OBJ/3MF/GLB.');
  lines.push('2) Print (Viewport B): Send toolpaths to FDM (X-bed / Y-Z head + elongating');
  lines.push('   leveling screws + continuous G28 homing + sub-melt temp safety), SLS (Z-piston');
  lines.push('   + X-Y galvo laser + recoater roller), or SLA (inverted submerge -> 405nm UV');
  lines.push('   LCD slice mask -> peel lift). Hover any hardware assembly >7s for details.');
  lines.push('3) Finish: Clean printer-free inspection stage with glass-shatter support');
  lines.push('   removal (InstancedMesh), SLS Dust Clearing, SLA IPA Wash Tank + UV Cure');
  lines.push('   Chamber, calibrated MPa/Ra Engineering Analysis (Float/Dock/Cut/Auto-dismiss).');
  lines.push('');
  lines.push('2. COMPLETE SYSTEM ARCHITECTURE & CONSTRAINTS');
  lines.push('--------------------------------------------------------------------------------');
  lines.push('- Hosting: Cloudflare Pages Free Tier; every static asset < 25 MiB.');
  lines.push('- Cross-Origin Isolation: COOP: same-origin, COEP: credentialless (allows');
  lines.push('  Hugging Face Hub model fetches while enabling SharedArrayBuffer + fallback).');
  lines.push('- Permissive Licenses Only: MIT, Apache-2.0, BSD, ISC, BSL-1.0 (0 copyleft).');
  lines.push('- Workers: Main UI Thread + slicer.worker.ts + sim.worker.ts + ai.worker.ts.');
  lines.push('- Responsive Zero-Overlap UI: Dedicated desktop flex column, mutually');
  lines.push('  exclusive <1024px drawers, Light/Dark CSS variables, 100dvh, 44px touch targets.');
  lines.push('');
  lines.push('3. SYSTEM FLOWCHARTS');
  lines.push('--------------------------------------------------------------------------------');
  for (const fc of FLOWCHARTS) {
    lines.push(fc.title);
    lines.push(fc.ascii);
    lines.push('');
  }
  lines.push('4. CORE ALGORITHMS & MATHEMATICAL MODELS');
  lines.push('--------------------------------------------------------------------------------');
  lines.push('- Overhang Detection: n . (0, 0, -1) > cos(theta_crit).');
  lines.push('- Contour Slicing: O(N + K) Z-plane edge-bucket intersection + loop chaining.');
  lines.push('- Organic Tree Supports: Vanek/Rahm top-down growth <= 45 deg lean angle,');
  lines.push('  grounded at z=0 with 1*layerHeight Z-gap, 2D clearance SDFs & branch merging.');
  lines.push('- Stadium Bead & Infill Math: A = (w - h)*h + pi*(h/2)^2; exact pattern');
  lines.push('  area-fraction formulas for Grid, Honeycomb, and Gyroid + Infill Angle.');
  lines.push('- Thermal ODE (All Fan States): dT/dt = (P_PID - (h_nat + h_fan*f_fan)(T-T_amb))/C_th.');
  lines.push('- Volumetric Flow: Q = lineWidthMm * layerHeightMm * feedrateMmS (mm^3/s).');
  lines.push('- Deterministic Scrubber: Pre-indexed monotonic segment timeline with prefix');
  lines.push('  bead counts per segment so forward/backward scrubbing updates drawRange in O(1).');
  lines.push('');
  lines.push('5. COMPLETE FILE-BY-FILE & DECLARATION WALKTHROUGH');
  lines.push('--------------------------------------------------------------------------------');
  for (const entry of fileEntries) {
    lines.push(`[FILE] ${entry.relPath} (${entry.totalLines} lines)`);
    lines.push(`Role: ${entry.summary}`);
    if (entry.blocks.length > 0) {
      lines.push('Key Declarations & Line Anchors:');
      for (const b of entry.blocks.slice(0, 28)) {
        lines.push(`  L${String(b.line).padStart(4, ' ')}: ${b.name} -> ${b.preview}`);
      }
      if (entry.blocks.length > 28) {
        lines.push(`  ... (+${entry.blocks.length - 28} additional declarations)`);
      }
    }
    lines.push('');
  }
  lines.push('6. SETUP, BUILD, TESTING & DEPLOYMENT');
  lines.push('--------------------------------------------------------------------------------');
  lines.push('- Install: npm install');
  lines.push('- Build WASM: npm run build:wasm');
  lines.push('- Build KB Index: npm run build:kb');
  lines.push('- Dev Server (COOP/COEP): npm run dev');
  lines.push('- Verify All: npm run license:check && npm run typecheck && npm test && npm run build && npm run verify:cloudflare');
  return lines.join('\n');
}

function makeCodeBlock(text) {
  return text.split('\n').map(
    (line) =>
      new Paragraph({
        spacing: { before: 0, after: 20 },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
        children: [
          new TextRun({
            text: line || ' ',
            font: 'Courier New',
            size: 18,
            color: '111113',
          }),
        ],
      }),
  );
}

async function buildDocx(fileEntries) {
  const children = [];
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 1200, after: 200 },
      children: [
        new TextRun({
          text: '3D PRINTING (FDM) VIRTUAL LAB',
          bold: true,
          size: 48,
          color: '111113',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 600 },
      children: [
        new TextRun({
          text: 'Complete System Architecture, Flowcharts, Algorithms & Line-by-Line Code Documentation',
          size: 24,
          color: '52525B',
        }),
      ],
    }),
  );

  const addH1 = (text) =>
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 320, after: 120 },
        children: [new TextRun({ text, bold: true, size: 32, color: '111113' })],
      }),
    );

  const addH2 = (text) =>
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 80 },
        children: [new TextRun({ text, bold: true, size: 24, color: '111113' })],
      }),
    );

  const addP = (text) =>
    children.push(
      new Paragraph({
        spacing: { after: 100 },
        children: [new TextRun({ text, size: 21, color: '27272A' })],
      }),
    );

  addH1('1. Project Overview & Plain-English Working Guide');
  addP(
    'The Zero-Cost 3D Printing Virtual Lab is a 100% client-side, local-first FDM 3D printing studio, Rust/WASM slicer, physics simulator, and AI tutor hosted statically on Cloudflare Pages at $0/month in synchronized Light & Dark monochromatic themes.',
  );
  addP(
    '1. Prepare (Viewport A — Model Studio): Choose a Default sample, design unlimited Solid/Hole parametric assemblies with manifold-3d CSG in Create mode, or Import .stl/.obj/.3mf/.glb/.gcode. Adjust PLA/PETG/ABS, layer height, Grid/Honeycomb/Gyroid infill density + angle, or grounded Tree/Standard supports with real-time reactive slicing.',
  );
  addP(
    '2. Print (Viewport B — Printer Sim): Click Send G-Code to 3D Printer. sim.worker.ts runs G28 homing, G29 5x5 bed probing, continuous natural+forced convection ODE thermal dynamics (updating accurately even at 0% fan), live spool rotation, flexing PTFE filament feed, and 5 failure detectors.',
  );
  addP(
    '3. Finish & End Result Analysis: Completed part and printed supports stay visible on the build plate. Inspect real-data End Result Analysis (with Float/Drag, Dock, Cut x, Show Analysis pill, and automatic dismissal on view transitions), run Clean Up Supports, export .json/.gcode, or click Remove Part & Print New.',
  );

  addH1('2. System Architecture & Licensing Summary');
  const archTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      ['Layer', 'Technology', 'License / Budget'],
      ['UI & Zero-Overlap Shell', 'React 19, Vite, Tailwind CSS variables, Zustand', 'MIT / < 250 MB RAM / 100dvh'],
      ['3D Graphics & CSG', 'Three.js WebGPURenderer/WebGL2 + manifold-3d CSG', 'MIT / Apache-2.0 / >= 55 fps'],
      ['WASM Slicer', 'Rust + Clipper2 + fflate (NO AGPL/GPL)', 'MIT / BSL-1.0'],
      ['Sim & Guardrailed AI', 'sim.worker.ts + Orama + bge-small-en-v1.5 + WebLLM/wllama', 'MIT / Apache-2.0'],
    ].map(
      (row, idx) =>
        new TableRow({
          children: row.map(
            (cell) =>
              new TableCell({
                shading: idx === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' } : undefined,
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 1, color: 'E4E4E7' },
                  bottom: { style: BorderStyle.SINGLE, size: 1, color: 'E4E4E7' },
                  left: { style: BorderStyle.SINGLE, size: 1, color: 'E4E4E7' },
                  right: { style: BorderStyle.SINGLE, size: 1, color: 'E4E4E7' },
                },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: cell, bold: idx === 0, size: 19, color: '111113' })],
                  }),
                ],
              }),
          ),
        }),
    ),
  });
  children.push(archTable);

  addH1('3. System Flowcharts');
  for (const fc of FLOWCHARTS) {
    addH2(fc.title);
    children.push(...makeCodeBlock(fc.ascii));
  }

  addH1('4. Core Algorithms & Mathematical Models');
  addP('• GPU Overhang Mask: Evaluates n · (0, 0, -1) > cos(theta_crit) in real time.');
  addP('• Contour Slicing: O(N + K) Z-plane edge-bucket triangle intersection and quantized loop chaining.');
  addP('• Grounded Supports: Vanek/Rahm organic tree growth (<= 45° lean) & vertical columns strictly grounded at z = 0 with 1 * layerHeight Z-gap.');
  addP('• Stadium Bead & Infill Math: A_bead = (w - h)·h + pi·(h/2)^2; pattern-calibrated spacing for Grid, Honeycomb, and Gyroid rotated by Infill Angle.');
  addP('• Deterministic Scrubber: Pre-indexed monotonic segment timeline with prefix bead counts per segment for O(1) non-duplicating drawRange scrubbing.');
  addP('• Continuous Convection Thermal ODE: dT/dt = (P_PID - (h_nat + h_fan * f_fan)(T - T_amb)) / C_th runs every tick even at 0% fan alongside partTempC heat buildup.');

  addH1('5. Complete File-by-File & Line-by-Line Code Walkthrough');
  for (const entry of fileEntries) {
    addH2(`${entry.relPath} (${entry.totalLines} lines)`);
    addP(entry.summary);
    if (entry.blocks.length > 0) {
      const blockText = entry.blocks
        .slice(0, 28)
        .map((b) => `L${String(b.line).padStart(4, ' ')}: ${b.name}  // ${b.preview}`)
        .join('\n');
      children.push(...makeCodeBlock(blockText));
    }
  }

  addH1('6. Setup, Build, Testing & Zero-Cost Deployment');
  children.push(
    ...makeCodeBlock(
      [
        'npm install',
        'npm run build:wasm',
        'npm run build:kb',
        'npm run dev',
        'npm run license:check && npm run typecheck && npm test && npm run build && npm run verify:cloudflare',
      ].join('\n'),
    ),
  );

  const doc = new Document({
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}

async function main() {
  const files = SOURCE_ROOTS.flatMap(collectSourceFiles);
  const fileEntries = files.map((relPath) => {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    const { totalLines, blocks } = summarizeFileBlocks(relPath, content);
    return {
      relPath,
      totalLines,
      blocks,
      summary: FILE_SUMMARIES[relPath] ?? 'Supporting module in the 3D Printing Virtual Lab monorepo.',
    };
  });

  const txtPath = path.join(outDir, 'COMPLETE_PROJECT_DOCUMENTATION.txt');
  fs.writeFileSync(txtPath, buildPlainTextDoc(fileEntries), 'utf8');

  const docxPath = path.join(outDir, 'COMPLETE_PROJECT_DOCUMENTATION.docx');
  const buf = await buildDocx(fileEntries);
  fs.writeFileSync(docxPath, buf);

  console.log(
    `[generate_docs] Generated ${fileEntries.length} file walkthroughs -> ${txtPath} (${(fs.statSync(txtPath).size / 1024).toFixed(1)} KiB) & ${docxPath} (${(fs.statSync(docxPath).size / 1024).toFixed(1)} KiB)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
