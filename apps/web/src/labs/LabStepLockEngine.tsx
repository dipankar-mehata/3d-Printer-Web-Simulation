import { useEffect, useState } from 'react';
import { Info, Lock, X } from 'lucide-react';
import { VIRTUAL_LABS } from './labRegistry';
import { parseLabRoute, postLabEvent } from './labRouter';
import { useLabStore } from '../store/useLabStore';

export function LabStepLockEngine() {
  const [route] = useState(() => parseLabRoute());
  const [stepIdx, setStepIdx] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const setPrinterProcess = useLabStore((s) => s.setPrinterProcess);
  const setAllowUnsupportedDemo = useLabStore((s) => s.setAllowUnsupportedDemo);

  const lab = route.labId ? VIRTUAL_LABS.find((l) => l.id === route.labId) ?? null : null;

  useEffect(() => {
    if (!lab) return;
    if (lab.process === 'FDM') setPrinterProcess('fdm');
    else if (lab.process === 'SLA') setPrinterProcess('sla');
    else if (lab.process === 'SLS') setPrinterProcess('sls');
    setAllowUnsupportedDemo(Boolean(lab.allowUnsupportedDemo));

    postLabEvent({
      type: 'LAB_READY',
      labId: lab.id,
      title: lab.title,
      totalSteps: lab.procedureSteps.length,
    });
  }, [lab, setAllowUnsupportedDemo, setPrinterProcess]);

  useEffect(() => {
    if (!lab) return;
    postLabEvent({
      type: 'LAB_STEP_CHANGED',
      labId: lab.id,
      stepIndex: stepIdx,
      totalSteps: lab.procedureSteps.length,
    });
  }, [lab, stepIdx]);

  if (route.invalidId && !dismissed) {
    return (
      <div className="fixed left-1/2 top-16 z-[65] flex -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-800 backdrop-blur-md dark:text-amber-200">
        <span>Lab ID &quot;{route.invalidId}&quot; not found — falling back to Sandbox mode.</span>
        <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss notice">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (!lab || !route.lock || dismissed) return null;

  const totalSteps = lab.procedureSteps.length;
  const currentInstruction = lab.procedureSteps[stepIdx] ?? '';
  const isLast = stepIdx >= totalSteps - 1;

  const handleFinish = () => {
    postLabEvent({
      type: 'LAB_COMPLETED',
      labId: lab.id,
      outcome: lab.expectedOutcome,
    });
    setDismissed(true);
  };

  return (
    <div
      data-testid="lab-step-lock-card"
      className="fixed bottom-4 left-4 z-[65] w-[min(390px,calc(100vw-2rem))] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-3.5 text-[var(--text-primary)] shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          <Lock className="h-3 w-3" />
          <span>Guided Mode: Step {stepIdx + 1} of {totalSteps}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setInfoOpen((v) => !v)}
            className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] hover:bg-[var(--bg-recessed)]"
            title="Lab Aim & Reference"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] hover:bg-[var(--bg-recessed)]"
            title="Close Guided Card"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <h3 className="mt-1 text-xs font-bold leading-snug">{lab.title}</h3>

      {infoOpen ? (
        <div className="mt-2 space-y-1.5 rounded-xl bg-[var(--bg-recessed)] p-2.5 text-[11px]">
          <p><strong>Aim:</strong> {lab.aim}</p>
          <p><strong>Outcome:</strong> {lab.expectedOutcome}</p>
          <p className="text-[10px] text-[var(--text-secondary)]"><strong>Ref:</strong> {lab.reference}</p>
        </div>
      ) : (
        <p className="mt-2 rounded-xl bg-[var(--bg-recessed)] p-2.5 text-[11.5px] leading-relaxed">
          {currentInstruction}
        </p>
      )}

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={stepIdx === 0}
          onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          className="h-7 rounded-lg border border-[var(--border-subtle)] px-2.5 text-[11px] font-medium disabled:opacity-40"
        >
          Back
        </button>
        {isLast ? (
          <button
            type="button"
            onClick={handleFinish}
            className="h-7 rounded-lg bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)]"
          >
            Complete Lab
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setStepIdx((i) => Math.min(totalSteps - 1, i + 1))}
            className="h-7 rounded-lg bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)]"
          >
            Next Step
          </button>
        )}
      </div>
    </div>
  );
}
