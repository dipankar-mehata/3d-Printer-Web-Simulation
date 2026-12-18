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
    title: 'Dual-Viewport Architecture & Draggable PiP',
    targetTestId: 'model-studio-pane',
    body: 'Left/Top is 3D Model & Slicer Studio; Right/Bottom is the live 3D Printer Simulation. Maximize either viewport anytime to get a compact, freely draggable Picture-in-Picture (PiP) preview.',
  },
  {
    title: 'Multi-Process Printer Selector (FDM, SLS, SLA)',
    targetTestId: 'printer-process-selector',
    body: 'Switch seamlessly between FDM (Filament), SLS (Laser Powder), and SLA (405 nm UV Resin) rigs with dedicated process materials, kinematics, and post-processing workflows.',
  },
  {
    title: 'Create Models, Heavy STL Import & Defaults',
    targetTestId: 'model-source-tabs',
    body: 'Build multi-object Solid/Hole CSG assemblies in Create, drop massive multi-hundred-thousand-triangle .stl/.obj/.3mf/.glb files via off-thread parsing, or choose curated benchmark parts.',
  },
  {
    title: 'Process Materials & Real-Time Layer Height',
    targetTestId: 'layer-height-slider',
    body: 'Select process materials (PLA/PETG/ABS, PA12/AlSi10Mg/Ti6Al4V, Standard/Tough/High-Temp Resins) and tune Layer Height — visually scaling beads, laser scan counts, and surface Ra.',
  },
  {
    title: 'Infill Patterns (Grid, Honeycomb, Gyroid) & Angle',
    targetTestId: 'infill-pattern-grid',
    body: 'Pick Grid, Honeycomb, or Gyroid infill, tune Fill Density (0–100%), and rotate Infill Angle (0–180°) with live real-time slicing.',
  },
  {
    title: 'Real-Time Tree Supports & Overhang Control',
    targetTestId: 'tree-supports-toggle',
    body: 'Enable grounded organic Tree Supports or Standard pillars with real-time overhang angle detection and density tuning, printed synchronously layer by layer.',
  },
  {
    title: 'Send to Printer & Click-to-Inspect Part Highlighting',
    targetTestId: 'send-gcode-btn',
    body: 'Click Send to 3D Printer to stream sliced contours into the active machine. Click or tap any part on the FDM, SLS, or SLA printer to highlight it cleanly and inspect its mechanical role and print impact.',
  },
  {
    title: 'Process Controls: Screws, Homing, Laser & UV Vat',
    targetTestId: 'printer-machine-tabs',
    body: 'Run continuous G28 Homing, elongating 4-corner leveling screws & melt-temp safety on FDM; control Laser Power/Recoater on SLS; or watch the flashing 405 nm UV LEDs & LCD mask screen on SLA.',
  },
  {
    title: '3D Controls & Top-Right XYZ Orientation Globe',
    targetTestId: 'studio-xyz-globe',
    body: 'Windows/Mac: Left-drag rotate, Right-drag (or Shift+drag) pan, Scroll zoom. Mobile: 1-finger rotate, 2-finger pinch zoom & pan. Click or drag the top-right XYZ globe to snap or orbit views.',
  },
  {
    title: 'Printer-Free Finish Stage, Top-Down UV Cure & Analysis',
    targetTestId: 'toggle-right-drawer',
    body: 'Upon completion, transition to a clean printer-free Finish Stage: clear SLS dust, run SLA IPA Wash Tank + Top-Down 405 nm UV Cure Chamber, shatter supports when present, and review MPa/Ra Engineering Analysis.',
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

  const pad = 4;
  const spotLeft = rect ? Math.max(4, rect.left - pad) : 0;
  const spotTop = rect ? Math.max(4, rect.top - pad) : 0;
  const spotWidth = rect ? Math.min(window.innerWidth - 8, rect.width + pad * 2) : 0;
  const spotHeight = rect ? Math.min(window.innerHeight - 8, rect.height + pad * 2) : 0;

  return (
    <div
      data-testid="tutorial-overlay"
      className="pointer-events-none fixed inset-0 z-[70]"
    >
      {/* 4-Panel Surround Mask so the highlighted target element is 100% sharp and NEVER blurred */}
      {rect ? (
        <>
          <div
            className="pointer-events-auto fixed left-0 right-0 top-0 bg-black/50 backdrop-blur-[2px]"
            style={{ height: spotTop }}
          />
          <div
            className="pointer-events-auto fixed bottom-0 left-0 right-0 bg-black/50 backdrop-blur-[2px]"
            style={{ top: spotTop + spotHeight }}
          />
          <div
            className="pointer-events-auto fixed left-0 bg-black/50 backdrop-blur-[2px]"
            style={{ top: spotTop, height: spotHeight, width: spotLeft }}
          />
          <div
            className="pointer-events-auto fixed right-0 bg-black/50 backdrop-blur-[2px]"
            style={{ top: spotTop, height: spotHeight, left: spotLeft + spotWidth }}
          />
        </>
      ) : (
        <div className="pointer-events-auto fixed inset-0 bg-black/50 backdrop-blur-[2px]" />
      )}

      {/* Top-Right Close / Skip Button (Always visible & tappable) */}
      <button
        type="button"
        data-testid="tutorial-close-btn"
        aria-label="Close Tutorial"
        onClick={() => closeTutorial(true)}
        className="touch-target pointer-events-auto fixed right-4 top-4 z-[75] flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-lg transition hover:bg-[var(--bg-recessed)]"
      >
        <X className="h-5 w-5" />
      </button>

      {/* Crisp Spotlight Ring around Target Element (Zero Blur Inside) */}
      {rect && (
        <div
          className="pointer-events-none fixed z-[71] rounded-2xl border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.25)] transition-all duration-200"
          style={{
            left: spotLeft,
            top: spotTop,
            width: spotWidth,
            height: spotHeight,
          }}
        />
      )}

      {/* Floating Attached Tooltip Card */}
      <div
        data-testid="tutorial-card"
        style={{ top: cardTop, left: cardLeft }}
        className="pointer-events-auto fixed z-[72] w-[340px] max-w-[calc(100vw-24px)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <span>
            Step {tutorialStep + 1} of {STEPS.length}
          </span>
          <button
            type="button"
            onClick={() => closeTutorial(true)}
            className="rounded-md px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-recessed)] hover:text-[var(--text-primary)]"
          >
            Skip
          </button>
        </div>

        <h3 className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">{current.title}</h3>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">{current.body}</p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={tutorialStep === 0}
            onClick={() => setTutorialStep(Math.max(0, tutorialStep - 1))}
            className="flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 text-[11px] font-medium text-[var(--text-primary)] disabled:opacity-35 hover:bg-[var(--bg-recessed)]"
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
            className="flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-[11px] font-semibold text-[var(--accent-fg)] hover:opacity-90"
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
