import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { useLabStore } from '../store/useLabStore';

interface TutorialStep {
  title: string;
  targetTestId: string;
  body: string;
}

const STEPS: TutorialStep[] = [
  {
    title: 'Dual-Viewport Architecture (Model Studio vs. 3D Printer)',
    targetTestId: 'model-studio-pane',
    body: 'Left/Top is the 3D Model & Slicer Studio; Right/Bottom is the live 3D Printer Simulation. Maximize either viewport anytime to inspect full-screen with a floating live Picture-in-Picture (PiP) window.',
  },
  {
    title: 'Create, Import, or Select Default 3D Models',
    targetTestId: 'model-source-tabs',
    body: 'Switch between Default benchmark models, the Parametric Model Creator (Cube, Cylinder, Cone, Sphere, Arch, Bracket), or Import your own .stl, .obj, .3mf, or .glb/.gltf files.',
  },
  {
    title: 'Material & Real-Time Layer Height Engine',
    targetTestId: 'layer-height-slider',
    body: 'Choose PLA, PETG, or ABS and adjust Layer Height (0.08–0.36 mm). Finer layers increase smoothness & strength; thicker layers speed up printing and visibly thicken each bead.',
  },
  {
    title: 'Infill Patterns (Grid, Honeycomb, Gyroid) & Angle',
    targetTestId: 'infill-pattern-grid',
    body: 'Pick Grid, Honeycomb, or Gyroid infill, tune Fill Density (0–100%), and rotate Infill Angle (0–180°). Toggle Preview Slices to see every pattern update live in 3D.',
  },
  {
    title: 'Real-Time Tree Supports & Standard Structures',
    targetTestId: 'tree-supports-toggle',
    body: 'Enable Supports and toggle between organic branching Tree Supports and Standard vertical pillars with real-time overhang angle and support density updates.',
  },
  {
    title: 'Send G-Code to 3D Printer',
    targetTestId: 'send-gcode-btn',
    body: 'Once your sliced layers look right, click "Send G-Code to 3D Printer" to transmit the exact toolpath, support trees, infill, and thermal profile directly to the 3D printer.',
  },
  {
    title: 'Printer Calibration: Home, Probe & Paper Test',
    targetTestId: 'printer-machine-tabs',
    body: 'Run Home (G28), Auto Probe (G29), or tune the 4-corner Manual Paper Test inside the Bed Leveling menu until optimal paper drag flashes Success.',
  },
  {
    title: 'Temperatures (Melting Physics), Extrusion & Cooling',
    targetTestId: 'printer-machine-tabs',
    body: 'Adjust Head/Bed Temps (exceeding polymer safe limits causes live melting deformation & warnings!), test Load/Unload/Extrude/Flow %, and control the Part Cooling Fan.',
  },
  {
    title: '3D Printer LCD, Telemetry Graphs & Finish Analytics',
    targetTestId: 'toggle-right-drawer',
    body: 'Monitor the live LCD screen on the printer chassis or open Telemetry for rolling uPlot charts. At 100%, inspect Print Quality, Structural Strength, and Real-Life Time on the Finish Page.',
  },
];

export function TutorialOverlay() {
  const tutorialOpen = useLabStore((s) => s.tutorialOpen);
  const tutorialStep = useLabStore((s) => s.tutorialStep);
  const setTutorialStep = useLabStore((s) => s.setTutorialStep);
  const closeTutorial = useLabStore((s) => s.closeTutorial);

  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(
    null,
  );

  const current = STEPS[Math.max(0, Math.min(STEPS.length - 1, tutorialStep))]!;

  useEffect(() => {
    if (!tutorialOpen) return;
    const updateRect = () => {
      const el = document.querySelector(`[data-testid="${current.targetTestId}"]`) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const r = el.getBoundingClientRect();
      setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
    };
    updateRect();
    window.addEventListener('resize', updateRect);
    return () => window.removeEventListener('resize', updateRect);
  }, [tutorialOpen, tutorialStep, current.targetTestId]);

  if (!tutorialOpen) return null;

  const isLast = tutorialStep >= STEPS.length - 1;
  const cardTop = rect
    ? Math.min(window.innerHeight - 230, Math.max(16, rect.top + rect.height + 12))
    : Math.max(80, window.innerHeight * 0.25);
  const cardLeft = rect
    ? Math.min(window.innerWidth - 360, Math.max(12, rect.left))
    : Math.max(12, window.innerWidth * 0.5 - 170);

  return (
    <div
      data-testid="tutorial-overlay"
      className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-[1px]"
    >
      {/* Top-Right Close / Skip Button (Always visible & tappable) */}
      <button
        type="button"
        data-testid="tutorial-close-btn"
        aria-label="Close Tutorial"
        onClick={() => closeTutorial(true)}
        className="touch-target fixed right-4 top-4 z-[75] flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-lg transition hover:bg-[var(--bg-recessed)]"
      >
        <X className="h-5 w-5" />
      </button>

      {/* Spotlight Ring around Target Element */}
      {rect && (
        <div
          className="pointer-events-none fixed rounded-2xl border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.42)] transition-all duration-200"
          style={{
            left: Math.max(4, rect.left - 4),
            top: Math.max(4, rect.top - 4),
            width: Math.min(window.innerWidth - 8, rect.width + 8),
            height: Math.min(window.innerHeight - 8, rect.height + 8),
          }}
        />
      )}

      {/* Floating Attached Tooltip Card */}
      <div
        data-testid="tutorial-card"
        style={{ top: cardTop, left: cardLeft }}
        className="fixed z-[72] w-[340px] max-w-[calc(100vw-24px)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
          <span>
            Step {tutorialStep + 1} of {STEPS.length}
          </span>
          <button
            type="button"
            onClick={() => closeTutorial(true)}
            className="rounded-md px-1.5 py-0.5 text-[10px] text-[#71717A] hover:bg-[#F3F4F6] hover:text-[#111113]"
          >
            Skip
          </button>
        </div>

        <h3 className="mt-1.5 text-sm font-semibold text-[#111113]">{current.title}</h3>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[#52525B]">{current.body}</p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={tutorialStep === 0}
            onClick={() => setTutorialStep(Math.max(0, tutorialStep - 1))}
            className="flex h-9 items-center gap-1 rounded-xl border border-[#E4E4E7] px-3 text-[11px] font-medium text-[#111113] disabled:opacity-35 hover:bg-[#F3F4F6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>
          <button
            type="button"
            data-testid="tutorial-next-btn"
            onClick={() => {
              if (isLast) closeTutorial(true);
              else setTutorialStep(tutorialStep + 1);
            }}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-[#111113] px-4 text-[11px] font-semibold text-white hover:bg-[#27272A]"
          >
            {isLast ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Finish &amp; Start
              </>
            ) : (
              <>
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
