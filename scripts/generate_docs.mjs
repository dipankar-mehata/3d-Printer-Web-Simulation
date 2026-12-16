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
  'packages/protocol/src/types.ts': 'Canonical TypeScript domain types, polymer Tg/thermal profiles, default slicer/machine configs, and lab scenario metadata.',
  'packages/protocol/src/commands.ts': 'Binary G-code command ring buffer (Uint8Array opcodes + Float32Array 10-float payloads) and GcodeTimeline/TimelineSegment definitions.',
  'packages/protocol/src/sab.ts': 'SharedArrayBuffer atomic header slots, 60Hz telemetry slots, bed mesh array, and packed bead ring buffer.',
  'packages/protocol/src/rpc.ts': 'Typed postMessage request/response unions for slicer.worker.ts, sim.worker.ts, and ai.worker.ts.',
  'packages/protocol/src/protocol.test.ts': 'Unit tests verifying lossless command packing, SharedArrayBuffer telemetry/bead ring reads, and polymer Tg constants.',
  'crates/slicer-wasm/src/lib.rs': 'wasm-bindgen entry point orchestrating mesh repair, contour slicing, organic tree supports, toolpath planning, and streaming 10-layer batches.',
  'crates/slicer-wasm/src/mesh_repair.rs': 'Watertightness half-edge check, degenerate triangle removal, minZ=0 bed alignment, and overhang area ratio.',
  'crates/slicer-wasm/src/contour_slicer.rs': 'O(N + K) edge-bucket Z-plane triangle intersection and quantized closed-loop contour chaining.',
  'crates/slicer-wasm/src/tree_support.rs': 'Vanek/Rahm organic tree support generator with 2D clearance SDFs, <=45-deg lean angle, and area-weighted branch merging.',
  'crates/slicer-wasm/src/toolpath_planner.rs': 'Clipper2 inward perimeter offsetting, Grid/Gyroid/Cubic/Lines infill clipping, and Skirt/Brim/Raft generation.',
  'crates/slicer-wasm/src/gcode_emitter.rs': 'Marlin/Klipper G-code emitter with ;LAYER: and ;TYPE: tags and volumetric E-extrusion calculation.',
  'apps/web/src/main.tsx': 'React 19 strict-mode root mount importing index.css and App.',
  'apps/web/src/App.tsx': 'Root application component rendering WorkspaceShell (WASM runs inside slicer.worker.ts).',
  'apps/web/src/App.test.ts': 'Smoke test verifying @lab/protocol defaults and SharedArrayBuffer byte-length computation.',
  'apps/web/src/index.css': 'Tailwind CSS v4 entrypoint forcing light monochromatic studio theme tokens and tabular-nums.',
  'apps/web/src/app/WorkspaceShell.tsx': '4-zone viewport-first workspace shell hosting CommandBar, SlicerDrawer, ViewportPane, TelemetryDrawer, ChatbotDrawer, and StorageModal.',
  'apps/web/src/store/useLabStore.ts': 'Zustand store managing lab scenarios, slicer/machine/transform state, 3-stage post-print state, and non-React transientTelemetry.',
  'apps/web/src/components/CommandBar.tsx': 'Floating top header with Lab selector, 1. Prepare -> 2. Print -> 3. Finish flow pill, Upload File, Print/Pause, and Export menu.',
  'apps/web/src/components/SlicerDrawer.tsx': 'Collapsible left panel with Simple/Advanced segmented tabs, Custom G-Code card, live rig controls, and reactive slicer sliders.',
  'apps/web/src/components/ViewportPane.tsx': 'Center 3D viewport host wiring ViewportScene, SlicerWorkerBridge, SimWorkerBridge, drag-and-drop, layer scrubber, and post-print bar.',
  'apps/web/src/components/TelemetryDrawer.tsx': 'Collapsible right slide-over drawer for 60Hz uPlot charts, Print Diagnostics feed, and Guided Lab 1-6 evaluator.',
  'apps/web/src/components/TelemetryChart.tsx': 'uPlot Canvas-2D 60Hz rolling time-series chart styled in crisp monochrome ink lines on white.',
  'apps/web/src/components/ChatbotDrawer.tsx': 'Slide-over AI Lab Assistant drawer with read-only telemetry context pills, 3-tier selector, and clickable KB citations.',
  'apps/web/src/components/StorageModal.tsx': 'OPFS/Cache API storage inspector with SHA-256 static asset integrity verification and one-click cache clear.',
  'apps/web/src/viewport/ViewportScene.ts': 'Three.js WebGPURenderer + WebGL2 fallback scene controller, studio lighting, OrbitControls, TransformControls, and 3-stage post-print animations.',
  'apps/web/src/viewport/PrinterRig.ts': 'Articulated Cartesian FDM printer digital twin (GLB + procedural fallback) with rotating spool, flexing PTFE path, LCD canvas, and 4 corner knobs.',
  'apps/web/src/viewport/ExtrusionPool.ts': 'Chunked BufferGeometry extrusion pools (ExtrusionPool + SupportExtrusionPool) with TSL cooling sheen, defect shaders, and O(1) drawRange scrubbing.',
  'apps/web/src/viewport/ExtrusionPool.test.ts': 'Unit tests verifying 55,000+ bead packing (<15 slabs), 4-gon LOD switch, and non-duplicating forward/backward timeline scrubbing.',
  'apps/web/src/viewport/SupportTreeMesh.ts': 'Progressive organic tree support branch mesh builder with dynamic capacity growth from 1,024 to 32,768 segments.',
  'apps/web/src/viewport/DefectShaders.ts': 'TSL node material evaluating real-time overhang mask n.(0,0,-1) > cos(theta_crit) and warping/sagging vertex displacements.',
  'apps/web/src/viewport/ModelLoaders.ts': 'STL, OBJ, and 3MF (fflate) parsers, three-mesh-bvh spatial index, Lay Flat on Face solver, and printer-space buffer extractor.',
  'apps/web/src/viewport/ModelLoaders.test.ts': 'Unit tests for STL parsing, overhang ratio sensitivity, Lay Flat orientation, and Z-up buffer extraction.',
  'apps/web/src/workers/slicer.worker.ts': 'Web Worker running crates/slicer-wasm with monotonic jobId cancellation and 10-layer progressive batch streaming.',
  'apps/web/src/workers/slicerBridge.ts': 'Main-thread RPC bridge to slicer.worker.ts with zero-copy Transferable buffers and stale jobId cancellation.',
  'apps/web/src/workers/gcodeCompiler.ts': 'Multi-dialect G-code parser (Marlin/Klipper/Cura/Prusa/Orca/Bambu), G2/G3 arc subdivision, timeline builder, and bed auto-centering.',
  'apps/web/src/workers/simEngine.ts': 'Fixed-timestep (1/120 s) FDM physics engine: G28 homing, G29 5x5 probe, thermal RC ODE, trapezoidal lookahead, and 4 failure modes.',
  'apps/web/src/workers/simEngine.test.ts': 'Unit tests verifying G28/G29/thermal ramp, all 4 deterministic failure triggers, and non-duplicating layer scrubbing.',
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
    title: 'Flowchart 1: End-to-End User Lifecycle',
    ascii: `+--------------+     +-------------------+     +-----------------------+
|  1. Prepare  | --> | Reactive Slicing  | --> | 2. Print (Sim Worker) |
| Load STL/OBJ |     | slicer.worker.ts  |     | G28 -> G29 -> Heat    |
| 3MF / .gcode |     | 10-layer batches  |     | Prime -> Layer Beads  |
+--------------+     +-------------------+     +-----------------------+
                                                           |
                                                           v
+-------------------+     +--------------------+     +-----------------+
| Reset to Prepare  | <-- | Clean Up Supports  | <-- |   3. Finish     |
| Remove Part & New |     | Detach SupportPool |     | Part + Supports |
+-------------------+     +--------------------+     +-----------------+`,
  },
  {
    title: 'Flowchart 2: Real-Time Reactive Side-Panel -> Slicer -> Viewport',
    ascii: `Side-Panel Slider/Toggle (0ms toggle / 120ms slider debounce)
   |
   +--> Increment monotonic sliceJobId (cancel stale in-flight job)
   |
   +--> Immediate 60fps GPU overhang mask update (DefectShaders.ts)
   |
   +--> slicer.worker.ts (Rust/WASM) streams 10-layer batches
           |
           +--> SupportTreeMesh + ExtrusionPool preview + ETA/mass
           +--> On Done: compileGcodeTimeline -> loadTimeline -> sim.worker`,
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
    title: 'Flowchart 4: Physics & 4-Mode Deterministic Failure Detection',
    ascii: `Fixed-Timestep Loop (dt = 1/120s * 1x..100x)
   |-- Thermal RC ODE (Nozzle tau=11s/48s, Bed tau=22s/95s)
   |-- Trapezoidal Lookahead + Volumetric Flow Q = w * h * v
   |
   +--> [1] Bed Adhesion / Spaghetti: zOffset > 0.14mm or unheated/unleveled
   +--> [2] Corner Warping: ABS/PETG bedTemp < Tg - 15C + high fan
   +--> [3] Stringing / Oozing: retraction < 2.5mm + high nozzleTemp
   +--> [4] Overhang Sagging: overhangRatio > 0.08 without supports`,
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
  lines.push('The 3D Printing Virtual Lab is a 100% client-side, local-first FDM 3D printing');
  lines.push('simulator, slicer, and AI engineering tutor that runs entirely in the browser');
  lines.push('at $0/month recurring server cost via static Cloudflare Pages hosting.');
  lines.push('1) Prepare: Load a sample STL or drop a custom .stl/.obj/.3mf/.gcode file.');
  lines.push('   Adjust material, layer height, infill, or organic tree supports; reactive');
  lines.push('   WASM slicing streams updated layers and support trees in real time.');
  lines.push('2) Print: sim.worker.ts executes G28 homing, G29 5x5 bed probing, thermal RC');
  lines.push('   ramp-up, prime line, and continuous bead deposition from the brass nozzle');
  lines.push('   with live spool rotation, flexing PTFE filament feed, and 4 failure modes.');
  lines.push('3) Finish: Completed part and tree supports remain on the bed. Clean Up');
  lines.push('   Supports detaches only support structures; Remove Part resets for a new print.');
  lines.push('');
  lines.push('2. COMPLETE SYSTEM ARCHITECTURE & CONSTRAINTS');
  lines.push('--------------------------------------------------------------------------------');
  lines.push('- Hosting: Cloudflare Pages Free Tier; every static asset < 25 MiB.');
  lines.push('- Cross-Origin Isolation: COOP: same-origin, COEP: credentialless (allows');
  lines.push('  Hugging Face Hub model fetches while enabling SharedArrayBuffer + fallback).');
  lines.push('- Permissive Licenses Only: MIT, Apache-2.0, BSD, ISC, BSL-1.0 (0 copyleft).');
  lines.push('- Workers: Main UI Thread + slicer.worker.ts + sim.worker.ts + ai.worker.ts.');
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
  lines.push('- Overhang Detection: n . (0, 0, -1) > cos(90 - theta_crit).');
  lines.push('- Contour Slicing: O(N + K) Z-plane edge-bucket intersection + loop chaining.');
  lines.push('- Organic Tree Supports: Vanek/Rahm top-down growth <= 45 deg lean angle,');
  lines.push('  2D clearance SDFs for O(1) collision avoidance, area-weighted branch merging.');
  lines.push('- Thermal RC ODE: dT/dt = clamp((T_target - T_actual) / tau, -maxRate, maxRate).');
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
    'The Zero-Cost 3D Printing Virtual Lab is a 100% client-side, local-first FDM 3D printing simulator, Rust/WASM slicer, and guardrailed AI engineering tutor hosted statically on Cloudflare Pages at $0/month.',
  );
  addP(
    '1. Prepare: Load a sample STL or drag-and-drop .stl/.obj/.3mf/.gcode. Adjusting any print setting triggers non-blocking reactive WASM slicing with monotonic jobId cancellation.',
  );
  addP(
    '2. Print: sim.worker.ts runs G28 homing, G29 5x5 bed probing, lumped thermal RC ramp-up, prime line, and continuous bead deposition from the brass nozzle with live spool rotation and flexing PTFE filament feed.',
  );
  addP(
    '3. Finish: Completed part and organic tree supports stay visible on the build plate. Clean Up Supports detaches only support structures; Remove Part & Start New Print resets cleanly.',
  );

  addH1('2. System Architecture & Licensing Summary');
  const archTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      ['Layer', 'Technology', 'License / Budget'],
      ['UI & State', 'React 19, Vite, Tailwind, Zustand', 'MIT / < 250 MB RAM'],
      ['3D Graphics', 'Three.js WebGPURenderer + WebGL2 fallback', 'MIT / >= 55 fps desktop'],
      ['WASM Slicer', 'Rust + manifold-3d + Clipper2', 'MIT / Apache-2.0 / BSL-1.0'],
      ['Sim & AI', 'sim.worker.ts + Orama + bge-small-en-v1.5 + WebLLM/wllama', 'MIT / Apache-2.0'],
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
  addP('• GPU Overhang Mask: Evaluates n · (0, 0, -1) > cos(90° - theta_crit) in real time.');
  addP('• Contour Slicing: O(N + K) Z-plane edge-bucket triangle intersection and quantized loop chaining.');
  addP('• Organic Tree Supports: Vanek/Rahm top-down growth within <= 45° lean angle, 2D clearance SDFs, and area-weighted branch merging.');
  addP('• Deterministic Scrubber: Pre-indexed monotonic segment timeline with prefix bead counts per segment for O(1) non-duplicating drawRange scrubbing.');
  addP('• Thermal RC ODE & Flow: Lumped-capacitance nozzle/bed ODEs and Q = w · h · v volumetric flow monitoring.');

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
