import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  CheckCircle2,
  Circle,
  Download,
  FlaskConical,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { VIRTUAL_LABS, type LabProcess, type VirtualLabDefinition } from './labRegistry';
import { MaterialJettingRig, type MjMode, type MjPhase } from './MaterialJettingRig';
import { BinderJettingRig, type BjPhase, type BjPowderType } from './BinderJettingRig';
import { useLabStore } from '../store/useLabStore';

const STORAGE_KEY = 'vlab_16_completed_steps_v1';

function loadStepState(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function SpecialRigViewport({ lab }: { lab: VirtualLabDefinition }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [exploded, setExploded] = useState(0);
  const [mjMode, setMjMode] = useState<MjMode>('dual');
  const [mjPhase, setMjPhase] = useState<MjPhase>('jetting');
  const [bjPowder, setBjPowder] = useState<BjPowderType>('metal');
  const [bjPhase, setBjPhase] = useState<BjPhase>('recoat');

  const playingRef = useRef(playing);
  const explodedRef = useRef(exploded);
  const mjModeRef = useRef(mjMode);
  const mjPhaseRef = useRef(mjPhase);
  const bjPowderRef = useRef(bjPowder);
  const bjPhaseRef = useRef(bjPhase);

  playingRef.current = playing;
  explodedRef.current = exploded;
  mjModeRef.current = mjMode;
  mjPhaseRef.current = mjPhase;
  bjPowderRef.current = bjPowder;
  bjPhaseRef.current = bjPhase;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const width = el.clientWidth || 560;
    const height = el.clientHeight || 280;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(14, 10, 15);
    camera.lookAt(0, 2.2, 0);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.15);
    const dir = new THREE.DirectionalLight(0xffffff, 1.25);
    dir.position.set(10, 16, 12);
    scene.add(hemi, dir);

    const mjRig = lab.process === 'MJ' ? new MaterialJettingRig() : null;
    const bjRig = lab.process === 'BJ' ? new BinderJettingRig() : null;
    if (mjRig) scene.add(mjRig.root);
    if (bjRig) scene.add(bjRig.root);

    let rafId = 0;
    let lastTime = performance.now();
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (mjRig) {
        mjRig.setMode(mjModeRef.current);
        mjRig.setPhase(mjPhaseRef.current);
        mjRig.setExploded(explodedRef.current);
        mjRig.step(dt, playingRef.current);
      }
      if (bjRig) {
        bjRig.setPowderType(bjPowderRef.current);
        bjRig.setPhase(bjPhaseRef.current);
        bjRig.setExploded(explodedRef.current);
        bjRig.step(dt, playingRef.current);
      }
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      const w = el.clientWidth || 560;
      const h = el.clientHeight || 280;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      mjRig?.dispose();
      bjRig?.dispose();
      renderer.dispose();
    };
  }, [lab.process]);

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="flex h-7 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 text-[11px] font-semibold text-[var(--accent-fg)]"
          >
            {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <label className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-secondary)]">
            Exploded
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={exploded}
              onChange={(e) => setExploded(Number(e.target.value))}
              className="w-20 accent-[#111113]"
            />
          </label>
        </div>

        {lab.process === 'MJ' && (
          <div className="flex flex-wrap items-center gap-1">
            {(['mono', 'dual', 'multicolor'] as MjMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMjMode(m)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize ${
                  mjMode === m
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                }`}
              >
                {m}
              </button>
            ))}
            <span className="mx-1 text-[var(--text-secondary)]">|</span>
            {(['jetting', 'curing', 'leveling', 'dissolve'] as MjPhase[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setMjPhase(p)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-medium capitalize ${
                  mjPhase === p
                    ? 'bg-sky-600 text-white'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                }`}
              >
                {p === 'dissolve' ? 'Dissolve Support' : p}
              </button>
            ))}
          </div>
        )}

        {lab.process === 'BJ' && (
          <div className="flex flex-wrap items-center gap-1">
            {(['metal', 'sand', 'ceramic'] as BjPowderType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setBjPowder(t)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize ${
                  bjPowder === t
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                }`}
              >
                {t}
              </button>
            ))}
            <span className="mx-1 text-[var(--text-secondary)]">|</span>
            {(['recoat', 'binder', 'cure', 'depowder', 'sinter'] as BjPhase[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setBjPhase(p)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-medium capitalize ${
                  bjPhase === p
                    ? 'bg-amber-600 text-white'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                }`}
              >
                {p === 'sinter' ? 'Furnace Sinter' : p}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        ref={containerRef}
        className="h-[250px] w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      />
      <p className="text-[10px] text-[var(--text-secondary)]">
        {lab.process === 'MJ'
          ? 'Live Material Jetting Rig: Piezoelectric droplet jetting + UV lamp flash + soluble gel support dissolution.'
          : 'Live Binder Jetting Rig: Room-temperature liquid binder (zero melting) + green-part depowdering + sintering glow.'}
      </p>
    </div>
  );
}

const PROCESS_FILTERS: Array<'ALL' | LabProcess> = ['ALL', 'FDM', 'SLA', 'SLS', 'MJ', 'BJ'];

export function VirtualLabsPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<'ALL' | LabProcess>('ALL');
  const [selectedId, setSelectedId] = useState<string>('lab-01');
  const [stepChecks, setStepChecks] = useState<Record<string, boolean>>(loadStepState);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  const setPrinterProcess = useLabStore((s) => s.setPrinterProcess);
  const setAllowUnsupportedDemo = useLabStore((s) => s.setAllowUnsupportedDemo);
  const setSlicerParam = useLabStore((s) => s.setSlicerParam);

  if (!open) return null;

  const filtered = filter === 'ALL' ? VIRTUAL_LABS : VIRTUAL_LABS.filter((l) => l.process === filter);
  const activeLab = VIRTUAL_LABS.find((l) => l.id === selectedId) ?? VIRTUAL_LABS[0]!;

  const toggleStep = (labId: string, idx: number) => {
    const key = `${labId}:${idx}`;
    setStepChecks((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  };

  const handleLaunchInSimulator = () => {
    if (activeLab.process === 'FDM') setPrinterProcess('fdm');
    else if (activeLab.process === 'SLA') setPrinterProcess('sla');
    else if (activeLab.process === 'SLS') setPrinterProcess('sls');
    setAllowUnsupportedDemo(Boolean(activeLab.allowUnsupportedDemo));
    if (activeLab.allowUnsupportedDemo) {
      setSlicerParam('supportsEnabled', false);
    }
    onClose();
  };

  const handleExportReport = () => {
    const completedSteps = activeLab.procedureSteps.filter(
      (_, idx) => stepChecks[`${activeLab.id}:${idx}`],
    ).length;
    const report = {
      labId: activeLab.id,
      number: activeLab.number,
      title: activeLab.title,
      process: activeLab.process,
      aim: activeLab.aim,
      completedSteps: `${completedSteps}/${activeLab.procedureSteps.length}`,
      expectedOutcome: activeLab.expectedOutcome,
      reference: activeLab.reference,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeLab.id}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-testid="virtual-labs-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[88dvh] w-full max-w-[1160px] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-[var(--text-primary)]" />
            <h2 className="text-sm font-semibold">Interactive Virtual Labs (16 Experiments)</h2>
          </div>
          <div className="flex items-center gap-1.5">
            {PROCESS_FILTERS.map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setFilter(pf)}
                className={`rounded-lg px-2 py-1 text-[10px] font-semibold transition ${
                  filter === pf
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-recessed)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {pf}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Virtual Labs"
              className="ml-2 flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-recessed)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left Rail: 16 Lab Cards */}
          <aside className="max-h-[210px] w-full shrink-0 overflow-y-auto border-b border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2 md:max-h-none md:w-[290px] md:border-b-0 md:border-r">
            <div className="space-y-1">
              {filtered.map((lab) => {
                const doneCount = lab.procedureSteps.filter((_, i) => stepChecks[`${lab.id}:${i}`]).length;
                const active = lab.id === activeLab.id;
                return (
                  <button
                    key={lab.id}
                    type="button"
                    onClick={() => setSelectedId(lab.id)}
                    className={`w-full rounded-xl border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--bg-surface)] shadow-xs'
                        : 'border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-mono font-semibold text-[var(--text-secondary)]">
                        EXP {lab.number} · {lab.process}
                      </span>
                      <span className="font-mono text-[var(--text-secondary)]">
                        {doneCount}/{lab.procedureSteps.length}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold leading-snug text-[var(--text-primary)]">
                      {lab.title}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Workspace: Selected Lab Details */}
          <section className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  <span>Experiment {activeLab.number}</span>
                  <span>·</span>
                  <span>{activeLab.process}</span>
                  {activeLab.syllabusRef && <span>({activeLab.syllabusRef})</span>}
                  {activeLab.allowUnsupportedDemo && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-300">
                      Unsupported Trial Demo
                    </span>
                  )}
                </div>
                <h3 className="mt-0.5 text-base font-bold">{activeLab.title}</h3>
              </div>
              <div className="flex items-center gap-1.5">
                {activeLab.process !== 'MJ' && activeLab.process !== 'BJ' && (
                  <button
                    type="button"
                    onClick={handleLaunchInSimulator}
                    className="h-8 rounded-xl bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)] hover:opacity-90"
                  >
                    Open in {activeLab.process} Simulator
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportReport}
                  className="flex h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2.5 text-[11px] font-medium hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  Report
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-4 text-[12px]">
              {/* Special 3D Rig for MJ (Exp 15) & BJ (Exp 16) */}
              {(activeLab.process === 'MJ' || activeLab.process === 'BJ') && (
                <SpecialRigViewport lab={activeLab} />
              )}

              <div>
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">Aim</h4>
                <p className="mt-1 leading-relaxed">{activeLab.aim}</p>
              </div>

              <div>
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  Materials Required
                </h4>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11.5px]">
                  {activeLab.materialsRequired.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  Interactive Procedure Checklist
                </h4>
                <div className="mt-1.5 space-y-1.5">
                  {activeLab.procedureSteps.map((step, idx) => {
                    const checked = Boolean(stepChecks[`${activeLab.id}:${idx}`]);
                    return (
                      <button
                        key={step}
                        type="button"
                        onClick={() => toggleStep(activeLab.id, idx)}
                        className="flex w-full items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)]/60 px-2.5 py-2 text-left text-[11.5px] transition hover:bg-[var(--bg-recessed)]"
                      >
                        {checked ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <Circle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                        )}
                        <span className={checked ? 'line-through opacity-75' : ''}>{step}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Observation Log Table */}
              {activeLab.defaultTrials && activeLab.defaultTrials.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Observation &amp; Comparison Table
                  </h4>
                  <div className="mt-1.5 overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-3 py-1.5 font-semibold">Trial</th>
                          <th className="px-3 py-1.5 font-semibold">Parameters</th>
                          <th className="px-3 py-1.5 font-semibold">Metrics</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeLab.defaultTrials.map((row) => (
                          <tr key={row.id} className="border-t border-[var(--border-subtle)]">
                            <td className="px-3 py-1.5 font-semibold">{row.label}</td>
                            <td className="px-3 py-1.5 font-mono text-[10.5px]">
                              {Object.entries(row.params).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[10.5px]">
                              {Object.entries(row.metrics).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Subsystem Cards */}
              {activeLab.subsystems && activeLab.subsystems.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Key Subsystems
                  </h4>
                  <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                    {activeLab.subsystems.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)]/50 p-2.5"
                      >
                        <div className="text-[11px] font-bold">{sub.name}</div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{sub.role}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Quiz */}
              {activeLab.quiz && activeLab.quiz.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Subsystem Identification Check
                  </h4>
                  <div className="mt-1.5 space-y-2.5">
                    {activeLab.quiz.map((q) => {
                      const picked = quizAnswers[q.id];
                      return (
                        <div
                          key={q.id}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)]/40 p-3"
                        >
                          <div className="text-[11.5px] font-semibold">{q.question}</div>
                          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                            {q.options.map((opt, idx) => {
                              const isPicked = picked === idx;
                              const isCorrect = idx === q.correctIndex;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: idx }))}
                                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition ${
                                    isPicked
                                      ? isCorrect
                                        ? 'border-emerald-600 bg-emerald-500/15 font-semibold text-emerald-700 dark:text-emerald-300'
                                        : 'border-red-500 bg-red-500/15 font-semibold text-red-700 dark:text-red-300'
                                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-recessed)]'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {picked !== undefined && (
                            <p className="mt-1.5 text-[10.5px] text-[var(--text-secondary)]">{q.explanation}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)]/60 p-3">
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  Expected Outcome
                </h4>
                <p className="mt-1 text-[11.5px]">{activeLab.expectedOutcome}</p>
                <p className="mt-2 text-[10px] text-[var(--text-secondary)]">
                  <strong>Reference:</strong> {activeLab.reference}
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
