export type LabProcess = 'FDM' | 'SLA' | 'SLS' | 'MJ' | 'BJ';
export type LabType = 'construction-principle' | 'printing-lab';

export interface LabQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LabTrialRow {
  id: string;
  label: string;
  params: Record<string, string | number>;
  metrics: Record<string, string>;
}

export interface VirtualLabDefinition {
  id: string;
  number: number;
  syllabusRef?: string;
  title: string;
  process: LabProcess;
  type: LabType;
  specimenLabel: string;
  allowUnsupportedDemo?: boolean;
  aim: string;
  materialsRequired: string[];
  procedureSteps: string[];
  expectedOutcome: string;
  reference: string;
  subsystems?: { id: string; name: string; role: string }[];
  quiz?: LabQuizQuestion[];
  defaultTrials?: LabTrialRow[];
}

export const VIRTUAL_LABS: VirtualLabDefinition[] = [
  // ===================== FDM LABS (1–8) =====================
  {
    id: 'lab-01',
    number: 1,
    title: 'FDM Construction & Working Principle',
    process: 'FDM',
    type: 'construction-principle',
    specimenLabel: 'Interactive FDM Printer Assembly',
    aim: 'To study the construction, major subsystems, and working principle of the Fused Deposition Modeling (FDM) 3D printing process using the virtual lab simulator.',
    materialsRequired: [
      '3D Printing Virtual Lab software environment (FDM module)',
      'Interactive 3D CAD assembly model of an FDM 3D printer',
      'Virtual thermoplastic filament spool (PLA/ABS/PETG)',
      'Computer workstation with display and simulator access',
    ],
    procedureSteps: [
      'Switch the active printer process to FDM and inspect the rigid frame, X-Y-Z stepper motors, linear guide rails, and belts.',
      'Locate the filament spool holder, extruder assembly (cold end + hot end), brass nozzle, cooling fans, and heated build plate.',
      'Trace the working principle: solid filament feeds through the drive gear into the heated liquefier and extrudes along the G-code toolpath.',
      'Observe Z-indexing per layer as the bed or gantry shifts by one layer height after each cross-section completes.',
      'Complete the subsystem identification check below to verify your understanding.',
    ],
    expectedOutcome: 'Constructional features and layer-by-layer material extrusion working principle of an FDM 3D printer studied and verified.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer. | ISO/ASTM 52900:2021.',
    subsystems: [
      { id: 'frame', name: 'Rigid Frame & Rails', role: 'Provides structural stiffness and guides smooth X-Y-Z gantry motion.' },
      { id: 'extruder', name: 'Extruder (Cold End + Hot End)', role: 'Grips thermoplastic filament and melts it in the heated liquefier.' },
      { id: 'nozzle', name: 'Brass Nozzle', role: 'Deposits a controlled bead width (typically 0.4 mm) onto the build plate.' },
      { id: 'bed', name: 'Heated Build Plate', role: 'Maintains base temperature to improve adhesion and reduce warping.' },
      { id: 'fan', name: 'Part Cooling Fan', role: 'Solidifies freshly deposited filament for crisp bridges and overhangs.' },
    ],
    quiz: [
      {
        id: 'fdm-q1',
        question: 'Which subsystem pushes solid filament into the heated liquefier?',
        options: ['Part Cooling Fan', 'Cold End Drive Gear', 'Heated Build Plate', 'Endstop Switch'],
        correctIndex: 1,
        explanation: 'The cold-end drive gear grips the filament and forces it into the hot-end melt zone.',
      },
      {
        id: 'fdm-q2',
        question: 'What is the primary purpose of the heated build plate in FDM?',
        options: ['To cure photopolymer resin', 'To sinter metal powder', 'To improve first-layer adhesion and reduce warping', 'To cool the brass nozzle'],
        correctIndex: 2,
        explanation: 'Keeping the base layer near Tg minimizes thermal contraction and curling.',
      },
    ],
  },
  {
    id: 'lab-02',
    number: 2,
    title: 'Print a Primitive Component — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'Calibration Cube / Cylinder / Stepped Block',
    aim: 'To slice and virtually print a primitive geometric component (cube, cylinder, or stepped block) using PLA, ABS, or PETG filament in the FDM 3D printing process.',
    materialsRequired: [
      'FDM simulator',
      'CAD/STL of primitive component (Calibration Cube, Cylinder, or Stepped Block)',
      'Virtual slicer',
      'PLA/ABS/PETG filament selection',
    ],
    procedureSteps: [
      'Load a primitive component (Calibration Cube, Cylinder, or Stepped Block) in the Model Studio.',
      'Orient the model flat on the build plate (use auto-flat base orientation).',
      'Select filament profile: PLA (~200°C/60°C), ABS (~240°C/100°C), or PETG (~235°C/80°C).',
      'Set 0.2 mm layer height, 20% infill, and 2–3 perimeter walls; verify the initial prime/outline path inside the simulator.',
      'Generate G-code, send to the 3D printer, run the FDM simulation, and inspect the finished part.',
    ],
    expectedOutcome: 'Primitive component sliced and virtually printed demonstrating basic setup, thermal selection, and layer deposition.',
    reference: 'Chua, C. K., & Leong, K. F. (2017). 3D Printing and Additive Manufacturing: Principles and Applications (5th ed.). World Scientific.',
  },
  {
    id: 'lab-03',
    number: 3,
    title: 'Print a Machine Component Requiring Support — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'L-Bracket / Flanged Bushing / Stepped Shaft Housing',
    aim: 'To prepare, slice, and virtually print a standard machine component containing overhangs/bridges requiring support structures using PLA, ABS, or PETG in FDM.',
    materialsRequired: [
      'FDM module',
      'Built-in overhanging machine component STL (L-Bracket, Flanged Bushing, or Stepped Shaft Housing)',
      'Slicer with support tools',
      'PLA/ABS/PETG filament',
    ],
    procedureSteps: [
      'Load an overhanging machine component and analyze overhangs exceeding 45° (triggers the flashing Support Required notice).',
      'Select your thermoplastic material and recommended nozzle/bed temperatures.',
      'Enable Supports (15–20% density, Z-distance gap) and verify the warning clears immediately.',
      'Slice and verify overhang coverage, then send G-code to the printer.',
      'Run the print simulation, shatter/remove supports on the Finish Page, and inspect the underside surface.',
    ],
    expectedOutcome: 'Machine component with overhanging features fabricated with supports preventing sagging.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer.',
  },
  {
    id: 'lab-04',
    number: 4,
    title: 'Print a Complex Component Requiring Support — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'Impeller / Manifold / Organic Bracket',
    aim: 'To plan build orientation, configure advanced support structures, and virtually print a complex multi-feature component using PLA, ABS, or PETG via FDM.',
    materialsRequired: [
      'FDM module',
      'Built-in complex component STL (Impeller / Manifold / Organic Bracket)',
      'Virtual slicer with Tree/Organic supports',
      'PLA/ABS/PETG filament',
    ],
    procedureSteps: [
      'Load the complex component and check manifold geometry and orientation.',
      'Test rotating the build orientation to minimize the total overhang area.',
      'Configure material temperatures and part cooling for fine details.',
      'Enable Tree/Organic supports with an interface layer; inspect channels and support accessibility.',
      'Simulate the print and evaluate printability, material consumption, and build time.',
    ],
    expectedOutcome: 'Complex component sliced and printed with optimized orientation and support placement.',
    reference: 'Redwood, B., Schöffer, F., & Garret, B. (2017). The 3D Printing Handbook: Technologies, Design and Applications. 3D Hubs.',
  },
  {
    id: 'lab-05',
    number: 5,
    title: 'Varying Layer Heights & Speeds — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'Curved / Sloped Test Specimen',
    aim: 'To investigate the effect of different layer heights and print speeds on surface resolution (stair-stepping effect) and total build time in FDM 3D printing.',
    materialsRequired: [
      'FDM module',
      'Curved/sloped Test Specimen STL',
      'Constant PLA (0.4 mm nozzle, 20% infill)',
      '3-Trial Observation Log',
    ],
    procedureSteps: [
      'Keep PLA, 0.4 mm nozzle, and 20% infill locked across all trials.',
      'Trial 1 (Fine): Set layer height to 0.1 mm and print speed to 40 mm/s; slice and record time & roughness.',
      'Trial 2 (Standard): Set layer height to 0.2 mm and print speed to 60 mm/s; slice and record metrics.',
      'Trial 3 (Draft): Set layer height to 0.3 mm and print speed to 90 mm/s; slice and record metrics.',
      'Compare stair-stepping roughness (Ra) vs. build time in the table to identify the optimal balance.',
    ],
    expectedOutcome: 'Smaller layer heights & slower speeds yield smoother surfaces with longer build times; larger heights & faster speeds trade finish for speed.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer.',
    defaultTrials: [
      { id: 't1', label: 'Trial 1 — Fine', params: { layerHeightMm: 0.1, speedMmS: 40 }, metrics: { estTime: '~58 min', raRoughness: '6.2 µm', quality: '94 / 100' } },
      { id: 't2', label: 'Trial 2 — Standard', params: { layerHeightMm: 0.2, speedMmS: 60 }, metrics: { estTime: '~26 min', raRoughness: '12.4 µm', quality: '82 / 100' } },
      { id: 't3', label: 'Trial 3 — Draft', params: { layerHeightMm: 0.3, speedMmS: 90 }, metrics: { estTime: '~14 min', raRoughness: '19.8 µm', quality: '64 / 100' } },
    ],
  },
  {
    id: 'lab-06',
    number: 6,
    title: 'Infill Patterns & Densities vs. Strength & Weight — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'Structural Bracket / Test Bar',
    aim: 'To evaluate and compare how infill patterns (Grid, Honeycomb, Gyroid) and densities (15%, 40%, 70%) influence part weight, material consumption, print time, and structural strength.',
    materialsRequired: [
      'FDM slicer & strength evaluation module',
      'Structural Bracket / Test Bar STL',
      'PLA/ABS/PETG filament',
    ],
    procedureSteps: [
      'Lock layer height to 0.2 mm and perimeters to 3 walls.',
      'Run the 3×3 matrix comparing Grid, Honeycomb, and Gyroid at 15%, 40%, and 70% density.',
      'Record Weight (g), Print Time, Relative Strength (MPa), and Strength-to-Weight ratio.',
      'Compare directional in-plane stiffness (Grid) against high strength-to-weight (Honeycomb) and near-isotropic strength (Gyroid).',
    ],
    expectedOutcome: 'Higher density increases weight/strength; Grid = fast vertical/in-plane stiffness, Honeycomb = high strength-to-weight, Gyroid = near-isotropic strength.',
    reference: 'Redwood, B., Schöffer, F., & Garret, B. (2017). The 3D Printing Handbook: Technologies, Design and Applications. 3D Hubs.',
    defaultTrials: [
      { id: 'g15', label: 'Grid 15%', params: { pattern: 'Grid', density: '15%' }, metrics: { weight: '14.2 g', time: '22 min', strength: '28 MPa' } },
      { id: 'g40', label: 'Grid 40%', params: { pattern: 'Grid', density: '40%' }, metrics: { weight: '22.8 g', time: '34 min', strength: '41 MPa' } },
      { id: 'g70', label: 'Grid 70%', params: { pattern: 'Grid', density: '70%' }, metrics: { weight: '33.1 g', time: '49 min', strength: '54 MPa' } },
      { id: 'h15', label: 'Honeycomb 15%', params: { pattern: 'Honeycomb', density: '15%' }, metrics: { weight: '14.8 g', time: '26 min', strength: '31 MPa' } },
      { id: 'h40', label: 'Honeycomb 40%', params: { pattern: 'Honeycomb', density: '40%' }, metrics: { weight: '23.5 g', time: '41 min', strength: '45 MPa' } },
      { id: 'h70', label: 'Honeycomb 70%', params: { pattern: 'Honeycomb', density: '70%' }, metrics: { weight: '34.0 g', time: '58 min', strength: '57 MPa' } },
      { id: 'y15', label: 'Gyroid 15%', params: { pattern: 'Gyroid', density: '15%' }, metrics: { weight: '14.5 g', time: '25 min', strength: '33 MPa' } },
      { id: 'y40', label: 'Gyroid 40%', params: { pattern: 'Gyroid', density: '40%' }, metrics: { weight: '23.1 g', time: '39 min', strength: '47 MPa' } },
      { id: 'y70', label: 'Gyroid 70%', params: { pattern: 'Gyroid', density: '70%' }, metrics: { weight: '33.6 g', time: '56 min', strength: '60 MPa' } },
    ],
  },
  {
    id: 'lab-07',
    number: 7,
    title: 'Angles & DfAM Designs Eliminating Supports — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'Overhang Angle Gauge (30°–75°)',
    allowUnsupportedDemo: true,
    aim: 'To study DfAM principles by testing overhang angles and self-supporting geometric features that eliminate the need for support structures.',
    materialsRequired: [
      'FDM module',
      'Overhang Angle Gauge STL (30°–75°)',
      'Redesignable component (90° overhang vs. 45° chamfer / teardrop hole)',
    ],
    procedureSteps: [
      'Enable Unsupported Trial Mode (Exp. 7) to print the 30°–75° gauge with Supports OFF.',
      'Observe drooping and poor underside quality past the 45° critical angle.',
      'Swap the 90° overhang / round horizontal hole for a 45° chamfer / teardrop hole.',
      'Re-slice without supports and verify the overhang warning disappears.',
      'Compare material savings, print time, and surface finish before vs. after redesign.',
    ],
    expectedOutcome: 'Self-supporting angles (<= 45°), chamfers, teardrop holes, and smart orientation remove the need for supports and reduce waste.',
    reference: 'Diegel, O., Nordin, A., & Motte, D. (2019). A Practical Guide to Design for Additive Manufacturing. Springer.',
    defaultTrials: [
      { id: 'd-before', label: 'Before DfAM (90°)', params: { feature: '90° overhang / round hole' }, metrics: { supports: 'Required', waste: '+28%', time: '44 min' } },
      { id: 'd-after', label: 'After DfAM (45°)', params: { feature: '45° chamfer / teardrop' }, metrics: { supports: 'None', waste: '0%', time: '31 min' } },
    ],
  },
  {
    id: 'lab-08',
    number: 8,
    title: 'Support Configurations: Removal vs. Surface Quality — FDM',
    process: 'FDM',
    type: 'printing-lab',
    specimenLabel: 'Multi-Feature Overhang Specimen',
    aim: 'To compare support types, interface layers, and Z-distances to balance ease of removal and minimal underside scarring.',
    materialsRequired: [
      'FDM module',
      'Multi-Feature Overhang Specimen STL',
      'PLA/ABS/PETG filament',
    ],
    procedureSteps: [
      'Trial 1: Linear/Grid 20% density, Z-distance 0.1 mm; note tight bond and higher scarring.',
      'Trial 2: Linear/Grid, Z-distance 0.2–0.3 mm + Support Interface roof ON; compare removal ease.',
      'Trial 3: Tree/Organic supports touching buildplate only; compare minimal contact marks and waste.',
    ],
    expectedOutcome: 'Moderate Z-gap + interface layers improve smoothness and ease of removal; tree supports minimize contact marks & waste on organic overhangs.',
    reference: 'Redwood, B., Schöffer, F., & Garret, B. (2017). The 3D Printing Handbook: Technologies, Design and Applications. 3D Hubs.',
    defaultTrials: [
      { id: 's1', label: 'Trial 1 — Linear 0.1mm', params: { type: 'Linear', zGap: '0.1 mm' }, metrics: { removalEase: 'Low', surfaceRa: '24 µm', mass: '8.4 g' } },
      { id: 's2', label: 'Trial 2 — Linear 0.25mm + Roof', params: { type: 'Linear + Interface', zGap: '0.25 mm' }, metrics: { removalEase: 'High', surfaceRa: '13 µm', mass: '9.1 g' } },
      { id: 's3', label: 'Trial 3 — Tree / Organic', params: { type: 'Tree', zGap: '0.25 mm' }, metrics: { removalEase: 'Very High', surfaceRa: '11 µm', mass: '5.2 g' } },
    ],
  },

  // ===================== SLA LABS (9–11) =====================
  {
    id: 'lab-09',
    number: 9,
    title: 'SLA Construction & Working Principle',
    process: 'SLA',
    type: 'construction-principle',
    specimenLabel: 'Interactive SLA Printer Assembly',
    aim: 'To study the construction, optical/mechanical subsystems, and photopolymerization working principle of Vat Polymerization (SLA).',
    materialsRequired: [
      'SLA module',
      'Interactive 3D SLA printer (with transparent lower body)',
      'Virtual UV-curable photopolymer resin vat',
    ],
    procedureSteps: [
      'Switch the active printer process to SLA and inspect the transparent lower body.',
      'Identify the 405 nm UV source, X-Y galvo/masking optics, optical window, resin vat + FEP film, Z actuator, and inverted build platform.',
      'Observe selective UV curing, layer peel/separation lift, and fresh resin reflow.',
      'Review mandatory post-processing stages: IPA washing and 405 nm UV post-curing.',
      'Complete the subsystem identification check below.',
    ],
    expectedOutcome: 'Constructional layout, selective UV photopolymerization, and mandatory post-processing stages understood.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer. | ISO/ASTM 52900:2021.',
    subsystems: [
      { id: 'uv', name: '405 nm UV Source', role: 'Emits ultraviolet light to trigger liquid photopolymer cross-linking.' },
      { id: 'vat', name: 'Resin Vat & FEP Film', role: 'Holds liquid photopolymer and allows cured layers to peel cleanly.' },
      { id: 'platform', name: 'Inverted Build Platform', role: 'Lowers into the vat and lifts cured layers upward step by step.' },
      { id: 'wash', name: 'IPA Wash Tank', role: 'Removes uncured liquid resin residue from the printed surface.' },
      { id: 'cure', name: '405 nm UV Cure Chamber', role: 'Finalizes mechanical strength via uniform post-print UV exposure.' },
    ],
    quiz: [
      {
        id: 'sla-q1',
        question: 'Why are SLA parts washed in IPA before UV post-curing?',
        options: ['To melt the support material', 'To remove uncured liquid resin residue', 'To sinter metal powder', 'To lower the part temperature'],
        correctIndex: 1,
        explanation: 'Washing removes tacky uncured resin so fine details remain sharp after final UV curing.',
      },
    ],
  },
  {
    id: 'lab-10',
    number: 10,
    title: 'Print a Machine Component Requiring Supports — SLA',
    process: 'SLA',
    type: 'printing-lab',
    specimenLabel: 'SLA Machine Component (PLA-Like / ABS-Like / PETG-Like Resin)',
    aim: 'To orient, generate supports, and virtually print a machine component using SLA with PLA-Like/ABS-Like/PETG-Like engineering resin profiles.',
    materialsRequired: [
      'SLA simulator',
      'Built-in machine component STL',
      'SLA pre-processor',
      'Virtual resin profile (PLA-Like, ABS-Like, PETG-Like)',
    ],
    procedureSteps: [
      'Load the machine component and tilt it 30°–45° to reduce peel force and avoid suction cups.',
      'Select an engineering resin profile (PLA-Like, ABS-Like, or PETG-Like) and 50 µm (0.05 mm) layer thickness.',
      'Generate pin-point SLA supports and check slice preview for floating islands.',
      'Run the inverted SLA print simulation.',
      'Complete the dynamically sized IPA Wash Tank, glass-shatter support removal, and UV Cure Chamber.',
    ],
    expectedOutcome: 'Machine component printed in SLA with angled orientation & pin-point supports, achieving high precision and smooth finish.',
    reference: 'Chua, C. K., & Leong, K. F. (2017). 3D Printing and Additive Manufacturing: Principles and Applications (5th ed.). World Scientific.',
  },
  {
    id: 'lab-11',
    number: 11,
    title: 'Print a Complex Component Requiring Supports — SLA',
    process: 'SLA',
    type: 'printing-lab',
    specimenLabel: 'Intricate Housing / Lattice / Fluidic Part',
    aim: 'To prepare, support, and virtually fabricate a complex component with fine details and internal features using SLA.',
    materialsRequired: [
      'SLA module',
      'Built-in complex component STL (Intricate Housing / Lattice / Fluidic Part)',
      'SLA support controls',
      'Virtual PLA-Like / ABS-Like / PETG-Like resin profile',
    ],
    procedureSteps: [
      'Load the complex component and check for enclosed resin-trap cavities.',
      'Orient to minimize peel cross-section area and protect critical surfaces.',
      'Set 25–50 µm fine resolution and generate delicate pin-point supports.',
      'Run the layer-by-layer inverted print, then run IPA Wash, UV Cure, and Support Removal.',
      'Evaluate feature resolution and warp-free surface finish.',
    ],
    expectedOutcome: 'Complex high-resolution component fabricated smoothly with proper orientation and drainage.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer.',
  },

  // ===================== SLS LABS (12–14) =====================
  {
    id: 'lab-12',
    number: 12,
    syllabusRef: 'orig. Exp. 10',
    title: 'SLS Construction & Working Principle',
    process: 'SLS',
    type: 'construction-principle',
    specimenLabel: 'Interactive SLS Printer Assembly',
    aim: 'To study the construction, thermal management system, and working principle of Selective Laser Sintering (SLS) powder bed fusion.',
    materialsRequired: [
      'SLS module',
      'Interactive 3D SLS printer assembly',
      'Virtual polymer powder bed',
    ],
    procedureSteps: [
      'Switch the active printer process to SLS and inspect the high-power laser and scanning galvanometer mirrors.',
      'Locate the powder feed hopper/piston, recoater roller, heated build chamber, and Z build piston.',
      'Observe chamber preheat just below melt temperature, powder spreading, laser sintering, and piston indexing.',
      'Note how unsintered powder naturally supports overhangs during the entire build.',
      'Complete the subsystem identification check below.',
    ],
    expectedOutcome: 'Constructional architecture, thermal sintering mechanics, and self-supporting powder bed principles understood.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer. | ISO/ASTM 52900:2021.',
    subsystems: [
      { id: 'laser', name: 'CO2 / Fiber Laser & Galvos', role: 'Directs high-energy beam across X-Y powder bed to sinter cross-sections.' },
      { id: 'recoater', name: 'Recoater Roller', role: 'Spreads a thin uniform layer of fresh powder from feed hopper to build bed.' },
      { id: 'chamber', name: 'Heated Build Chamber', role: 'Preheats powder just below melting point to prevent warping.' },
      { id: 'powder', name: 'Unsintered Powder Bed', role: 'Acts as natural self-support for overhangs and internal cavities.' },
    ],
    quiz: [
      {
        id: 'sls-q1',
        question: 'Why are breakaway support structures generally NOT required in SLS?',
        options: ['The laser cuts them away', 'Unsintered surrounding powder naturally supports the part', 'Parts are always printed hollow', 'Gravity is disabled'],
        correctIndex: 1,
        explanation: 'The compacted loose powder bed holds overhanging features in place throughout the build.',
      },
    ],
  },
  {
    id: 'lab-13',
    number: 13,
    syllabusRef: 'orig. Exp. 12',
    title: 'Print a Machine Component — SLS',
    process: 'SLS',
    type: 'printing-lab',
    specimenLabel: 'SLS Machine Component (PA12 / Polymer Powder)',
    aim: 'To set up the build volume, configure sintering parameters, and virtually print a machine component using SLS.',
    materialsRequired: [
      'SLS simulator',
      'Built-in machine component STL',
      'Virtual powder profile (PLA-Like / ABS-Like / PETG-Like / PA12)',
    ],
    procedureSteps: [
      'Load the component into the SLS build chamber (note zero breakaway supports required!).',
      'Configure chamber preheat, 100 µm (0.1 mm) layer thickness, laser power, and scan speed.',
      'Slice and execute the laser-sintering + recoater dust animation.',
      'Cool the powder cake and run virtual Clear Powder / Dust extraction.',
      'Inspect the metallic/matte finish and mechanical uniformity.',
    ],
    expectedOutcome: 'Machine component fabricated via powder-bed self-support with uniform consolidation and zero support scars.',
    reference: 'Chua, C. K., & Leong, K. F. (2017). 3D Printing and Additive Manufacturing: Principles and Applications (5th ed.). World Scientific.',
  },
  {
    id: 'lab-14',
    number: 14,
    syllabusRef: 'orig. Exp. 13',
    title: 'Print a Complex Component — SLS',
    process: 'SLS',
    type: 'printing-lab',
    specimenLabel: 'Conformal Cooling Block / Lattice / Articulated Link',
    aim: 'To prepare and virtually fabricate a complex component with intricate internal passages or interlocking features using SLS.',
    materialsRequired: [
      'SLS module',
      'Built-in complex component STL (Conformal Cooling Block / Lattice / Articulated Link)',
      'Virtual powder material profile',
    ],
    procedureSteps: [
      'Load the complex STL and verify minimum wall thickness and powder escape holes.',
      'Orient for even cross-sectional heat distribution across the build chamber.',
      'Configure layer thickness, laser power, hatch spacing, and bed preheat.',
      'Run the SLS build, then perform controlled cooling and internal-channel depowdering.',
      'Compare design freedom against FDM and SLA.',
    ],
    expectedOutcome: 'Complex component with internal channels produced without physical support structures.',
    reference: 'Redwood, B., Schöffer, F., & Garret, B. (2017). The 3D Printing Handbook: Technologies, Design and Applications. 3D Hubs.',
  },

  // ===================== MATERIAL JETTING (15) =====================
  {
    id: 'lab-15',
    number: 15,
    syllabusRef: 'orig. Exp. 14',
    title: 'Working Principle of Material Jetting (MJ)',
    process: 'MJ',
    type: 'construction-principle',
    specimenLabel: 'Interactive Material Jetting 3D Rig',
    aim: 'To study the construction, piezoelectric inkjet printhead carriage, instant UV curing, multi-material jetting, and soluble support dissolution in Material Jetting (MJ).',
    materialsRequired: [
      'Interactive Three.js Material Jetting Rig',
      'Model photopolymer & soluble gel support reservoirs',
      'Carriage-mounted UV curing lamps',
    ],
    procedureSteps: [
      'Explore the printhead carriage, model/support reservoirs, UV lamps, leveling roller, and Z-axis build tray.',
      'Press Play to watch the inkjet carriage sweep and jet microscopic model + soluble support droplets.',
      'Observe the carriage-mounted UV lamps flash and instantly solidify each droplet row.',
      'Toggle Multi-Material / Full-Color mode to demonstrate rigid + elastomer and color bands.',
      'Run Dissolve Soluble Support to reveal the smooth finished part.',
    ],
    expectedOutcome: 'Multi-material droplet jetting, instant UV curing, and soluble support removal principles understood.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer. | ISO/ASTM 52900:2021.',
    subsystems: [
      { id: 'head', name: 'Piezoelectric Inkjet Carriage', role: 'Selectively jets microscopic photopolymer and soluble support droplets.' },
      { id: 'uv', name: 'Carriage UV Curing Lamps', role: 'Immediately cures each jetted droplet row after deposition.' },
      { id: 'roller', name: 'Leveling Roller', role: 'Maintains uniform layer thickness across the entire build tray.' },
      { id: 'tray', name: 'Z-Axis Build Tray', role: 'Lowers by one layer height after each curing sweep.' },
    ],
    quiz: [
      {
        id: 'mj-q1',
        question: 'How are Material Jetting supports typically removed?',
        options: ['Snapped off with pliers', 'Dissolved in a water-jet / bath', 'Burned in a furnace', 'Vacuumed as loose powder'],
        correctIndex: 1,
        explanation: 'MJ uses a gel-like soluble support material that washes away cleanly in water.',
      },
    ],
  },

  // ===================== BINDER JETTING (16) =====================
  {
    id: 'lab-16',
    number: 16,
    syllabusRef: 'orig. Exp. 15',
    title: 'Working Principle of Binder Jetting (BJ)',
    process: 'BJ',
    type: 'construction-principle',
    specimenLabel: 'Interactive Binder Jetting 3D Rig',
    aim: 'To study the room-temperature powder recoating, liquid binder jetting, green-part formation, depowdering, and secondary strengthening stages in Binder Jetting (BJ).',
    materialsRequired: [
      'Interactive Three.js Binder Jetting Rig',
      'Powder supply bed (metal / sand / ceramic-gypsum selector)',
      'Liquid binding agent reservoir & inkjet carriage',
    ],
    procedureSteps: [
      'Select a powder type (Metal, Sand, or Ceramic-Gypsum) and inspect the supply bed, recoater roller, inkjet carriage, and lowering build platform.',
      'Press Play to watch the recoater roller spread a uniform dry powder layer.',
      'Observe the inkjet carriage selectively deposit room-temperature liquid binder droplets (zero thermal melting).',
      'Run Cure / Dry Green Part -> Depowder -> Secondary Strengthen (Furnace Sinter heat glow or Infiltrant Coat).',
    ],
    expectedOutcome: 'Room-temperature binder jetting, green-part handling, depowdering, and secondary sintering/infiltration understood.',
    reference: 'Gibson, I., Rosen, D., Stucker, B., & Khorasani, M. (2021). Additive Manufacturing Technologies (3rd ed.). Springer. | ISO/ASTM 52900:2021.',
    subsystems: [
      { id: 'supply', name: 'Powder Supply Bed', role: 'Raises incrementally to provide fresh dry powder for each layer.' },
      { id: 'roller', name: 'Recoating Roller', role: 'Spreads a thin uniform layer of dry powder across the build bed.' },
      { id: 'binder', name: 'Inkjet Binder Head', role: 'Selectively deposits liquid binding agent at room temperature (zero melting).' },
      { id: 'furnace', name: 'Secondary Sintering / Infiltrant', role: 'Strengthens the fragile green part into a functional final component.' },
    ],
    quiz: [
      {
        id: 'bj-q1',
        question: 'What is the fragile bound part called immediately after Binder Jetting before sintering/infiltration?',
        options: ['Sintered part', 'Green part', 'Cured resin', 'Brim part'],
        correctIndex: 1,
        explanation: 'A binder-bound powder part before final thermal sintering or infiltration is known as a green part.',
      },
    ],
  },
];
