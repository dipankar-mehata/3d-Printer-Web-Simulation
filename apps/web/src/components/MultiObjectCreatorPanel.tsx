import { memo, useState } from 'react';
import {
  AlignCenterHorizontal,
  ArrowDownToLine,
  Combine,
  Copy,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Grid,
  Lock,
  MinusCircle,
  Move,
  Pencil,
  PlusCircle,
  PlusSquare,
  Redo2,
  RotateCw,
  Scaling,
  Scissors,
  Trash2,
  Undo2,
  Unlock,
} from 'lucide-react';
import {
  type CustomShapeKind,
  useLabStore,
} from '../store/useLabStore';
import { buildCustomObjectsAssemblyStl } from '../viewport/ParametricModelCreator';

const CREATOR_SHAPES: readonly { kind: CustomShapeKind; label: string }[] = [
  { kind: 'box', label: 'Box' },
  { kind: 'cylinder', label: 'Cylinder' },
  { kind: 'cone', label: 'Cone' },
  { kind: 'sphere', label: 'Sphere' },
  { kind: 'torus', label: 'Torus' },
  { kind: 'tube', label: 'Tube' },
  { kind: 'prism', label: 'Prism' },
  { kind: 'wedge', label: 'Wedge' },
  { kind: 'arch', label: 'Arch' },
  { kind: 'plate', label: 'Plate' },
];

export const MultiObjectCreatorPanel = memo(function MultiObjectCreatorPanel() {
  const customObjects = useLabStore((s) => s.customObjects);
  const selectedObjectId = useLabStore((s) => s.selectedObjectId);
  const pastLen = useLabStore((s) => s.creatorHistoryPast.length);
  const futureLen = useLabStore((s) => s.creatorHistoryFuture.length);
  const transformMode = useLabStore((s) => s.transformMode);
  const creatorRotateSnap15 = useLabStore((s) => s.creatorRotateSnap15);
  const creatorGridSnapMm = useLabStore((s) => s.creatorGridSnapMm);
  const creatorUniformScale = useLabStore((s) => s.creatorUniformScale);

  const addCustomObject = useLabStore((s) => s.addCustomObject);
  const updateCustomObject = useLabStore((s) => s.updateCustomObject);
  const selectCustomObject = useLabStore((s) => s.selectCustomObject);
  const duplicateCustomObject = useLabStore((s) => s.duplicateCustomObject);
  const deleteCustomObject = useLabStore((s) => s.deleteCustomObject);
  const dropCustomObjectToBed = useLabStore((s) => s.dropCustomObjectToBed);
  const centerCustomObjectOnBed = useLabStore((s) => s.centerCustomObjectOnBed);
  const mirrorCustomObject = useLabStore((s) => s.mirrorCustomObject);
  const undoCreator = useLabStore((s) => s.undoCreator);
  const redoCreator = useLabStore((s) => s.redoCreator);
  const bakeCustomBoolean = useLabStore((s) => s.bakeCustomBoolean);
  const setTransformMode = useLabStore((s) => s.setTransformMode);
  const setCreatorSnap = useLabStore((s) => s.setCreatorSnap);

  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [booleanNotice, setBooleanNotice] = useState<string | null>(null);

  const selected =
    customObjects.find((o) => o.id === selectedObjectId) ?? customObjects[0] ?? null;

  const handleExportCustomStl = async () => {
    const res = await buildCustomObjectsAssemblyStl(customObjects);
    const blob = new Blob([res.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${res.displayName.replace(/[^a-zA-Z0-9_-]+/g, '_')}.stl`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBakeBoolean = async (op: 'union' | 'subtract' | 'intersect') => {
    const ok = await bakeCustomBoolean(op);
    setBooleanNotice(
      ok
        ? `Baked ${op} mesh into watertight solid.`
        : 'Add at least 2 visible overlapping shapes/holes for CSG.',
    );
    window.setTimeout(() => setBooleanNotice(null), 3200);
  };

  return (
    <div data-testid="multi-object-creator" className="space-y-2.5 text-[11px]">
      {/* Undo / Redo / Duplicate / STL Export Bar */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="creator-undo-btn"
            disabled={pastLen === 0}
            onClick={undoCreator}
            title="Undo (Ctrl/Cmd+Z)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="creator-redo-btn"
            disabled={futureLen === 0}
            onClick={redoCreator}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="creator-duplicate-btn"
            disabled={!selected}
            onClick={() => selected && duplicateCustomObject(selected.id)}
            title="Duplicate Selected (Ctrl/Cmd+D)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-35"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          data-testid="creator-export-stl-btn"
          onClick={() => void handleExportCustomStl()}
          className="flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[10px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]"
        >
          <Download className="h-3 w-3" />
          Export .stl
        </button>
      </div>

      {/* Add Solid (+) / Add Hole (-) Buttons */}
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          data-testid="creator-add-solid-btn"
          onClick={() => addCustomObject(selected && selected.kind !== 'baked' ? selected.kind : 'box', 'solid')}
          className="flex h-7 items-center justify-center gap-1 rounded-lg bg-[var(--accent)] px-2 text-[10px] font-semibold text-[var(--accent-fg)] transition hover:opacity-90"
        >
          <PlusCircle className="h-3 w-3" />
          Add Solid (+)
        </button>
        <button
          type="button"
          data-testid="creator-add-hole-btn"
          onClick={() => addCustomObject('cylinder', 'hole')}
          className="flex h-7 items-center justify-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 text-[10px] font-semibold text-red-600 dark:text-red-400 transition hover:bg-red-500/20"
        >
          <MinusCircle className="h-3 w-3" />
          Add Hole (-)
        </button>
      </div>

      {/* 10 Parametric Shape Switcher */}
      <div className="grid grid-cols-5 gap-1">
        {CREATOR_SHAPES.map(({ kind, label }) => {
          const isActive = selected?.kind === kind;
          return (
            <button
              key={kind}
              type="button"
              data-testid={`create-shape-${kind}`}
              onClick={() => {
                if (selected && selected.kind !== 'baked' && !selected.locked) {
                  updateCustomObject(selected.id, { kind }, true);
                } else {
                  addCustomObject(kind, 'solid');
                }
              }}
              className={`rounded-lg border px-1 py-1 text-[9px] font-medium transition ${
                isActive
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PlusSquare className="mx-auto mb-0.5 h-2.5 w-2.5" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Unlimited Objects Hierarchy List */}
      <div
        data-testid="creator-objects-list"
        className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
      >
        {customObjects.map((obj) => {
          const isSel = selected?.id === obj.id;
          return (
            <div
              key={obj.id}
              data-testid={`creator-obj-row-${obj.id}`}
              onClick={() => selectCustomObject(obj.id)}
              className={`flex cursor-pointer items-center justify-between gap-1 rounded-md px-1.5 py-1 text-[10px] transition ${
                isSel
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]'
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-1">
                <button
                  type="button"
                  title="Toggle Solid (+) / Hole (-)"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateCustomObject(
                      obj.id,
                      { role: obj.role === 'solid' ? 'hole' : 'solid' },
                      true,
                    );
                  }}
                  className={`shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-bold ${
                    obj.role === 'hole'
                      ? 'bg-red-500 text-white'
                      : isSel
                        ? 'bg-white/20 text-current'
                        : 'bg-[var(--bg-recessed)] text-[var(--text-primary)]'
                  }`}
                >
                  {obj.role === 'hole' ? '-' : '+'}
                </button>
                {editingNameId === obj.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={obj.name}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => updateCustomObject(obj.id, { name: e.target.value })}
                    onBlur={() => setEditingNameId(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setEditingNameId(null);
                    }}
                    className="w-full rounded px-1 text-[10px] text-[var(--text-primary)] bg-[var(--bg-elevated)]"
                  />
                ) : (
                  <span className="truncate font-medium">{obj.name}</span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  title="Rename Object"
                  onClick={() => setEditingNameId(editingNameId === obj.id ? null : obj.id)}
                  className="rounded p-0.5 opacity-75 hover:opacity-100"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  title={obj.visible ? 'Hide Object' : 'Show Object'}
                  onClick={() => updateCustomObject(obj.id, { visible: !obj.visible }, true)}
                  className="rounded p-0.5 opacity-75 hover:opacity-100"
                >
                  {obj.visible ? <Eye className="h-2.5 w-2.5" /> : <EyeOff className="h-2.5 w-2.5" />}
                </button>
                <button
                  type="button"
                  title={obj.locked ? 'Unlock' : 'Lock'}
                  onClick={() => updateCustomObject(obj.id, { locked: !obj.locked }, true)}
                  className="rounded p-0.5 opacity-75 hover:opacity-100"
                >
                  {obj.locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                </button>
                <button
                  type="button"
                  title="Delete Object"
                  data-testid={`delete-obj-${obj.id}`}
                  onClick={() => deleteCustomObject(obj.id)}
                  className="rounded p-0.5 opacity-75 hover:text-red-400 hover:opacity-100"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Object Gizmo, Precision & Dimensions */}
      {selected && (
        <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2">
          {/* Gizmo Tool Selector + Snap */}
          <div className="flex items-center justify-between gap-1">
            <div className="grid grid-cols-3 gap-0.5 rounded-md bg-[var(--bg-recessed)] p-0.5">
              {(
                [
                  ['translate', 'W', Move],
                  ['rotate', 'E', RotateCw],
                  ['scale', 'R', Scaling],
                ] as const
              ).map(([mode, hotkey, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`gizmo-${mode}`}
                  onClick={() => setTransformMode(mode)}
                  title={`${mode} (${hotkey})`}
                  className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                    transformMode === mode
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className="h-2.5 w-2.5" />
                  <span>{hotkey}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCreatorSnap({ creatorRotateSnap15: !creatorRotateSnap15 })}
                title="Toggle 15° Rotation Snap"
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                  creatorRotateSnap15
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                15°
              </button>
              <button
                type="button"
                onClick={() =>
                  setCreatorSnap({
                    creatorGridSnapMm:
                      creatorGridSnapMm === 0 ? 1 : creatorGridSnapMm === 1 ? 5 : 0,
                  })
                }
                title="Cycle Grid Snap (Off / 1mm / 5mm)"
                className={`flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                  creatorGridSnapMm > 0
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <Grid className="h-2.5 w-2.5" />
                {creatorGridSnapMm === 0 ? 'Free' : `${creatorGridSnapMm}mm`}
              </button>
            </div>
          </div>

          {/* Parametric Dimensions (editable for unbaked primitives) */}
          {selected.kind !== 'baked' && (
            <div className="grid grid-cols-2 gap-x-2 gap-y-1">
              <label className="block">
                <div className="flex justify-between text-[9px] text-[var(--text-secondary)]">
                  <span>W (mm)</span>
                  <span className="font-mono tabular-nums">{selected.widthMm}</span>
                </div>
                <input
                  type="range"
                  data-testid="creator-width-slider"
                  min={4}
                  max={140}
                  step={1}
                  disabled={selected.locked}
                  value={selected.widthMm}
                  onChange={(e) =>
                    updateCustomObject(selected.id, {
                      widthMm: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <label className="block">
                <div className="flex justify-between text-[9px] text-[var(--text-secondary)]">
                  <span>D (mm)</span>
                  <span className="font-mono tabular-nums">{selected.depthMm}</span>
                </div>
                <input
                  type="range"
                  data-testid="creator-depth-slider"
                  min={4}
                  max={140}
                  step={1}
                  disabled={selected.locked}
                  value={selected.depthMm}
                  onChange={(e) =>
                    updateCustomObject(selected.id, {
                      depthMm: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <label className="block">
                <div className="flex justify-between text-[9px] text-[var(--text-secondary)]">
                  <span>H (mm)</span>
                  <span className="font-mono tabular-nums">{selected.heightMm}</span>
                </div>
                <input
                  type="range"
                  data-testid="creator-height-slider"
                  min={2}
                  max={140}
                  step={1}
                  disabled={selected.locked}
                  value={selected.heightMm}
                  onChange={(e) =>
                    updateCustomObject(selected.id, {
                      heightMm: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <label className="block">
                <div className="flex justify-between text-[9px] text-[var(--text-secondary)]">
                  <span>{selected.kind === 'prism' ? 'Sides' : 'Wall'}</span>
                  <span className="font-mono tabular-nums">
                    {selected.kind === 'prism' ? selected.sides : `${selected.wallThicknessMm}mm`}
                  </span>
                </div>
                {selected.kind === 'prism' ? (
                  <input
                    type="range"
                    min={3}
                    max={16}
                    step={1}
                    disabled={selected.locked}
                    value={selected.sides}
                    onChange={(e) =>
                      updateCustomObject(selected.id, {
                        sides: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                ) : (
                  <input
                    type="range"
                    min={1.5}
                    max={16}
                    step={0.5}
                    disabled={selected.locked}
                    value={selected.wallThicknessMm}
                    onChange={(e) =>
                      updateCustomObject(selected.id, {
                        wallThicknessMm: Number.parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                )}
              </label>
            </div>
          )}

          {/* Numeric Position XYZ + Uniform Scale */}
          <div className="grid grid-cols-4 gap-1">
            {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
              <label key={axis} className="block text-[9px] text-[var(--text-secondary)]">
                <span className="block text-center font-mono">{axis}</span>
                <input
                  type="number"
                  step={creatorGridSnapMm > 0 ? creatorGridSnapMm : 1}
                  disabled={selected.locked}
                  value={Math.round(selected.positionMm[idx]! * 10) / 10}
                  onChange={(e) => {
                    const val = Number.parseFloat(e.target.value);
                    if (!Number.isFinite(val)) return;
                    const nextPos: [number, number, number] = [...selected.positionMm];
                    nextPos[idx] = idx === 2 ? Math.max(0, val) : Math.max(-95, Math.min(95, val));
                    updateCustomObject(selected.id, { positionMm: nextPos });
                  }}
                  className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1 py-0.5 text-center font-mono text-[10px] text-[var(--text-primary)] tabular-nums"
                />
              </label>
            ))}
            <label className="block text-[9px] text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => setCreatorSnap({ creatorUniformScale: !creatorUniformScale })}
                className="block w-full text-center font-mono underline"
                title="Toggle Uniform Scale Lock"
              >
                {creatorUniformScale ? 'Scale=' : 'ScaleX'}
              </button>
              <input
                type="number"
                step={0.1}
                min={0.2}
                max={4}
                disabled={selected.locked}
                value={Math.round(selected.scale[0] * 10) / 10}
                onChange={(e) => {
                  const val = Math.max(0.2, Math.min(4, Number.parseFloat(e.target.value) || 1));
                  updateCustomObject(selected.id, {
                    scale: creatorUniformScale
                      ? [val, val, val]
                      : [val, selected.scale[1], selected.scale[2]],
                  });
                }}
                className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1 py-0.5 text-center font-mono text-[10px] text-[var(--text-primary)] tabular-nums"
              />
            </label>
          </div>

          {/* Precision Quick Actions */}
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => dropCustomObjectToBed(selected.id)}
              className="flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-primary)] hover:opacity-80"
            >
              <ArrowDownToLine className="h-2.5 w-2.5" />
              Drop
            </button>
            <button
              type="button"
              onClick={() => centerCustomObjectOnBed(selected.id)}
              className="flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-primary)] hover:opacity-80"
            >
              <AlignCenterHorizontal className="h-2.5 w-2.5" />
              Center
            </button>
            <button
              type="button"
              onClick={() => mirrorCustomObject(selected.id, 'x')}
              className="flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-primary)] hover:opacity-80"
            >
              <FlipHorizontal2 className="h-2.5 w-2.5" />
              Mirror X
            </button>
          </div>
        </div>
      )}

      {/* Manifold CSG Boolean Operations */}
      <div className="space-y-1">
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            data-testid="boolean-union-btn"
            disabled={customObjects.filter((o) => o.visible).length < 2}
            onClick={() => void handleBakeBoolean('union')}
            className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[9px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-40"
          >
            <Combine className="h-2.5 w-2.5" />
            Union
          </button>
          <button
            type="button"
            data-testid="boolean-subtract-btn"
            disabled={customObjects.filter((o) => o.visible).length < 2}
            onClick={() => void handleBakeBoolean('subtract')}
            className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[9px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-40"
          >
            <Scissors className="h-2.5 w-2.5" />
            Cut Hole
          </button>
          <button
            type="button"
            data-testid="boolean-intersect-btn"
            disabled={customObjects.filter((o) => o.visible).length < 2}
            onClick={() => void handleBakeBoolean('intersect')}
            className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[9px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-40"
          >
            Intersect
          </button>
        </div>
        {booleanNotice && (
          <div className="rounded bg-[var(--bg-recessed)] px-2 py-1 text-[9px] text-[var(--text-secondary)]">
            {booleanNotice}
          </div>
        )}
      </div>
    </div>
  );
});
