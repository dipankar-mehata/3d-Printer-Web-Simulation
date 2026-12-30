import { computeRealLifeAnalysis } from '../analysis/analysis-engine.js';
import {
  POLYMER_PROFILES,
  SAMPLE_MODELS,
  SLA_MATERIALS,
  SLS_MATERIALS,
} from '../core/constants.js';
import { clearChildren, downloadTextFile, el } from '../core/dom.js';
import { formatDuration } from '../core/math-utils.js';
import { simFrameRef } from '../core/store.js';

export function mountModelPanel({ rootEl, store, modelViewport, onRequestSlice, onSendToPrinter }) {
  const LAB = window.LAB_CONFIG || null;
  const controls = LAB?.controls || null; // null = full sandbox mode
  const has = (k) => !controls || controls.includes(k);

  const allowedSamples = LAB?.models
    ? SAMPLE_MODELS.filter((m) => LAB.models.includes(m.id))
    : SAMPLE_MODELS;

  const triggerSlice = (delayMs = 0) => {
    const buf = modelViewport.computePrinterSpaceBuffers();
    if (buf) onRequestSlice(buf.positions, delayMs);
  };

  const render = () => {
    const st = store.getState();
    const s = st.slicer;
    const proc = st.printerProcess;
    clearChildren(rootEl);

    // 1. Model Selector Dropdown (+ optional Import .stl)
    const sel = el(
      'select',
      {
        className: 'select-input',
        'data-tour': 'model-select',
        'aria-label': 'Select Model',
        onChange: async (e) => {
          const sample = allowedSamples.find((m) => m.id === e.target.value);
          if (!sample) return;
          store.setState({ selectedSampleId: sample.id });
          const info = await modelViewport.loadSample(sample);
          if (info) {
            store.setState({ modelInfo: { ...store.getState().modelInfo, name: sample.name, ...info } });
            onRequestSlice(info.positions, 0);
          }
        },
      },
      allowedSamples.map((m) => el('option', { value: m.id, selected: m.id === st.selectedSampleId, text: m.name })),
    );

    const modelCardChildren = [el('div', { className: 'panel-card-title', text: 'Models' }), sel];
    if (has('import')) {
      const fileInput = el('input', {
        type: 'file',
        accept: LAB ? '.stl' : '.stl,.obj,.3mf,.glb,.gltf,.gcode,.gco,.g',
        className: 'hidden',
        onChange: async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const ext = (file.name.split('.').pop() || '').toLowerCase();
          if (ext === 'gcode' || ext === 'gco' || ext === 'g') {
            onSendToPrinter({ customGcode: await file.text(), filename: file.name });
            return;
          }
          try {
            const info = await modelViewport.loadFile(file);
            store.setState({ modelInfo: { ...store.getState().modelInfo, name: file.name, ...info } });
            onRequestSlice(info.positions, 0);
          } catch (err) {
            store.setState({ slicingError: err.message });
          }
        },
      });
      modelCardChildren.push(
        fileInput,
        el('button', { type: 'button', className: 'btn', 'data-tour': 'import-btn', text: 'Import .stl', onClick: () => fileInput.click() }),
      );
    }
    rootEl.appendChild(el('div', { className: 'panel-card', 'data-tour': 'source-tabs' }, modelCardChildren));

    // 2. Orientation / Angle Controls + Overhang Threshold (Lab 07 & sandbox)
    if (has('orientation')) {
      const axes = [
        ['X', 0],
        ['Y', 1],
        ['Z', 2],
      ];
      rootEl.appendChild(
        el('div', { className: 'panel-card', 'data-tour': 'orientation-card' }, [
          el('div', { className: 'panel-card-title', text: 'Model Angle & Overhangs' }),
          ...axes.map(([label, idx]) =>
            el('label', { className: 'field-label' }, [
              el('div', { className: 'field-row' }, [
                el('span', { text: `Rotate ${label}` }),
                el('span', { className: 'mono tabular-nums', text: `${Math.round(st.transform.rotationDeg[idx])}°` }),
              ]),
              el('input', {
                type: 'range', className: 'range-input', min: -90, max: 90, step: 5, value: Math.round(st.transform.rotationDeg[idx]),
                onInput: (e) => {
                  if (!modelViewport.partMesh) return;
                  const rad = (Number.parseFloat(e.target.value) * Math.PI) / 180;
                  if (idx === 0) modelViewport.partMesh.rotation.x = rad;
                  else if (idx === 1) modelViewport.partMesh.rotation.y = rad;
                  else modelViewport.partMesh.rotation.z = rad;
                  modelViewport.updateOverhangColors(store.getState().slicer.overhangThresholdDeg);
                  modelViewport.clampAndReportTransform();
                },
              }),
            ]),
          ),
          el('label', { className: 'field-label' }, [
            el('div', { className: 'field-row' }, [
              el('span', { text: 'Overhang Angle Highlight' }),
              el('span', { className: 'mono tabular-nums', text: `${s.overhangThresholdDeg}°` }),
            ]),
            el('input', {
              type: 'range', className: 'range-input', min: 25, max: 75, step: 5, value: s.overhangThresholdDeg,
              onInput: (e) => {
                const deg = Number.parseInt(e.target.value, 10);
                store.setState({ slicer: { ...store.getState().slicer, overhangThresholdDeg: deg } });
                modelViewport.updateOverhangColors(deg);
                triggerSlice(80);
              },
            }),
          ]),
          el('button', { type: 'button', className: 'btn', text: 'Drop Flat to Bed', onClick: () => modelViewport.dropToBed() }),
        ]),
      );
    }

    // 3. Process Material Selector
    if (has('material')) {
      const matOptions =
        proc === 'sls'
          ? Object.values(SLS_MATERIALS).map((m) => ({ value: m.id, label: m.name }))
          : proc === 'sla'
            ? Object.values(SLA_MATERIALS).map((m) => ({ value: m.id, label: m.name }))
            : Object.values(POLYMER_PROFILES).map((m) => ({ value: m.id, label: `${m.id} — ${m.name}` }));
      const curMat = proc === 'sls' ? st.slsConfig.material : proc === 'sla' ? st.slaConfig.material : s.polymer;
      rootEl.appendChild(
        el('div', { className: 'panel-card', 'data-tour': 'material-card' }, [
          el('div', { className: 'panel-card-title', text: `${proc.toUpperCase()} Material` }),
          el(
            'select',
            {
              className: 'select-input',
              onChange: (e) => {
                const val = e.target.value;
                if (proc === 'sls') {
                  const m = SLS_MATERIALS[val];
                  store.setState({ slsConfig: { ...st.slsConfig, material: val, laserPowerW: m.recommendedLaserPowerW, bedPreheatC: m.recommendedBedPreheatC, chamberTempTargetC: m.recommendedChamberTempC } });
                } else if (proc === 'sla') {
                  const m = SLA_MATERIALS[val];
                  store.setState({ slaConfig: { ...st.slaConfig, material: val, exposureTimeS: m.recommendedExposureS, bottomExposureS: m.recommendedBottomExposureS, vatTempTargetC: m.recommendedVatTempC } });
                } else {
                  const p = POLYMER_PROFILES[val];
                  store.setState({ slicer: { ...s, polymer: val, nozzleTempC: p.recommendedNozzleTemp, bedTempC: p.recommendedBedTemp, fanPercent: p.recommendedFanPercent } });
                }
                triggerSlice(0);
              },
            },
            matOptions.map((o) => el('option', { value: o.value, selected: o.value === curMat, text: o.label })),
          ),
        ]),
      );
    }

    // 4. Layer Height / Speed / Infill
    const slicerKids = [];
    if (has('layerHeight')) {
      slicerKids.push(
        el('label', { className: 'field-label' }, [
          el('div', { className: 'field-row' }, [el('span', { text: 'Layer Height' }), el('span', { className: 'mono tabular-nums', text: `${s.layerHeightMm.toFixed(2)} mm` })]),
          el('input', {
            type: 'range', className: 'range-input', min: 0.08, max: 0.36, step: 0.02, value: s.layerHeightMm,
            onInput: (e) => {
              store.setState({ slicer: { ...store.getState().slicer, layerHeightMm: Number.parseFloat(e.target.value) } });
              triggerSlice(80);
            },
          }),
        ]),
      );
    }
    if (has('speed')) {
      slicerKids.push(
        el('label', { className: 'field-label' }, [
          el('div', { className: 'field-row' }, [el('span', { text: 'Print Speed' }), el('span', { className: 'mono tabular-nums', text: `${s.printSpeedMmS} mm/s` })]),
          el('input', {
            type: 'range', className: 'range-input', min: 20, max: 140, step: 5, value: s.printSpeedMmS,
            onInput: (e) => {
              store.setState({ slicer: { ...store.getState().slicer, printSpeedMmS: Number.parseInt(e.target.value, 10) } });
              triggerSlice(80);
            },
          }),
        ]),
      );
    }
    if (has('infill')) {
      slicerKids.push(
        el('div', { className: 'seg-group' }, ['grid', 'honeycomb', 'gyroid'].map((pat) =>
          el('button', {
            type: 'button',
            className: `tab-btn ${s.infillPattern === pat ? 'active' : ''}`,
            text: pat[0].toUpperCase() + pat.slice(1),
            onClick: () => {
              store.setState({ slicer: { ...store.getState().slicer, infillPattern: pat } });
              triggerSlice(0);
            },
          }),
        )),
        el('label', { className: 'field-label' }, [
          el('div', { className: 'field-row' }, [el('span', { text: 'Infill Density' }), el('span', { className: 'mono tabular-nums', text: `${s.infillDensityPercent}%` })]),
          el('input', {
            type: 'range', className: 'range-input', min: 0, max: 100, step: 5, value: s.infillDensityPercent,
            onInput: (e) => {
              store.setState({ slicer: { ...store.getState().slicer, infillDensityPercent: Number.parseInt(e.target.value, 10) } });
              triggerSlice(80);
            },
          }),
        ]),
      );
    }
    if (slicerKids.length > 0) {
      rootEl.appendChild(el('div', { className: 'panel-card', 'data-tour': 'slicer-card' }, [el('div', { className: 'panel-card-title', text: 'Print Settings' }), ...slicerKids]));
    }

    // 5. Support Structure Controls (toggle, style, density, Z-gap, interface layer)
    if (has('supports') || has('supportConfig')) {
      const supKids = [
        el('div', { className: 'field-row' }, [
          el('span', { style: 'font-size:11px;font-weight:700;', text: 'Support Structure' }),
          el('button', {
            type: 'button',
            className: `btn ${s.supportsEnabled ? 'btn-primary' : ''}`,
            text: s.supportsEnabled ? 'ON' : 'OFF',
            onClick: () => {
              store.setState({ slicer: { ...store.getState().slicer, supportsEnabled: !store.getState().slicer.supportsEnabled } });
              triggerSlice(0);
            },
          }),
        ]),
      ];
      if (s.supportsEnabled) {
        supKids.push(
          el('div', { className: 'field-grid-2' }, [['standard', 'Linear'], ['tree', 'Tree']].map(([style, label]) =>
            el('button', {
              type: 'button',
              className: `btn ${s.supportStyle === style ? 'btn-primary' : ''}`,
              text: label,
              onClick: () => {
                store.setState({ slicer: { ...store.getState().slicer, supportStyle: style } });
                triggerSlice(0);
              },
            }),
          )),
          el('label', { className: 'field-label' }, [
            el('div', { className: 'field-row' }, [el('span', { text: 'Overhang Angle Range' }), el('span', { className: 'mono tabular-nums', text: `${s.overhangThresholdDeg}°` })]),
            el('input', {
              type: 'range', className: 'range-input', min: 25, max: 75, step: 5, value: s.overhangThresholdDeg,
              onInput: (e) => {
                const deg = Number.parseInt(e.target.value, 10);
                store.setState({ slicer: { ...store.getState().slicer, overhangThresholdDeg: deg } });
                modelViewport.updateOverhangColors(deg);
                triggerSlice(60);
              },
            }),
          ]),
          el('label', { className: 'field-label' }, [
            el('div', { className: 'field-row' }, [el('span', { text: 'Support Density' }), el('span', { className: 'mono', text: `${s.supportDensityPercent}%` })]),
            el('input', {
              type: 'range', className: 'range-input', min: 10, max: 50, step: 5, value: s.supportDensityPercent,
              onInput: (e) => {
                store.setState({ slicer: { ...store.getState().slicer, supportDensityPercent: Number.parseInt(e.target.value, 10) } });
                triggerSlice(60);
              },
            }),
          ]),
        );
        if (has('supportConfig')) {
          const easeScore = st.compiledPlan?.supportAnalysis?.easeScore ?? 75;
          supKids.push(
            el('label', { className: 'field-label' }, [
              el('div', { className: 'field-row' }, [el('span', { text: 'Contact Z-Distance Gap' }), el('span', { className: 'mono', text: `${(s.supportZGapMm || 0.2).toFixed(2)} mm` })]),
              el('input', {
                type: 'range', className: 'range-input', min: 0.1, max: 0.4, step: 0.05, value: s.supportZGapMm || 0.2,
                onInput: (e) => {
                  store.setState({ slicer: { ...store.getState().slicer, supportZGapMm: Number.parseFloat(e.target.value) } });
                  triggerSlice(80);
                },
              }),
            ]),
            el('div', { className: 'field-row' }, [
              el('span', { style: 'font-size:11px;color:var(--text-secondary);', text: 'Support Interface Layer' }),
              el('button', {
                type: 'button',
                className: `btn ${s.supportInterfaceEnabled ? 'btn-primary' : ''}`,
                text: s.supportInterfaceEnabled ? 'ON' : 'OFF',
                onClick: () => {
                  store.setState({ slicer: { ...store.getState().slicer, supportInterfaceEnabled: !store.getState().slicer.supportInterfaceEnabled } });
                  triggerSlice(0);
                },
              }),
            ]),
            el('div', { className: 'kpi-box' }, [
              el('div', { className: 'kpi-label', text: 'Removal Ease & Underside Finish' }),
              el('div', { className: 'mono tabular-nums', style: 'font-size:11px;font-weight:700;', text: `${easeScore}% easy removal` }),
            ]),
          );
        }
      }
      rootEl.appendChild(el('div', { className: 'panel-card', 'data-tour': 'supports-card' }, supKids));
    }

    // 6. Live Engineering Metrics (Lab 06 & Sandbox)
    if (has('metrics') && st.totalLayers > 0) {
      const a = computeRealLifeAnalysis(st, simFrameRef);
      rootEl.appendChild(
        el('div', { className: 'panel-card', 'data-tour': 'metrics-card' }, [
          el('div', { className: 'panel-card-title', text: 'Live Print Metrics' }),
          el('div', { className: 'field-grid-2' }, [
            el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Print Time' }), el('div', { className: 'mono tabular-nums', style: 'font-size:11.5px;font-weight:700;', text: formatDuration(a.timeSec) })]),
            el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Weight' }), el('div', { className: 'mono tabular-nums', style: 'font-size:11.5px;font-weight:700;', text: `${a.massGrams.toFixed(1)} g` })]),
            el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Strength' }), el('div', { className: 'mono tabular-nums', style: 'font-size:11.5px;font-weight:700;', text: `${a.strengthMpa} MPa` })]),
            el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Quality' }), el('div', { className: 'mono tabular-nums', style: 'font-size:11.5px;font-weight:700;', text: `${a.qualityScore}% (${a.qualityGrade})` })]),
          ]),
        ]),
      );
    }

    // 7. Mandatory Support Gate Alert
    if (st.supportGateBlocked) {
      rootEl.appendChild(
        el('div', { className: 'panel-card banner-pulse', style: 'background:var(--warning-bg);border-color:var(--warning-border);color:var(--warning);' }, [
          el('span', { style: 'font-size:11px;font-weight:700;', text: 'Overhangs > 45° detected. Enable Supports to print.' }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Enable Supports',
            onClick: () => {
              store.setState({ slicer: { ...store.getState().slicer, supportsEnabled: true }, supportGateBlocked: false });
              triggerSlice(0);
            },
          }),
        ]),
      );
    }

    // 8. Summary & Print Action
    const canSend = st.totalLayers > 0 && st.modelInfo.inBounds && !st.supportGateBlocked;
    rootEl.appendChild(
      el('div', { className: 'panel-card' }, [
        el('div', { className: 'mono tabular-nums', style: 'font-size:10.5px;color:var(--text-secondary);' }, [
          st.slicingStatus === 'slicing'
            ? `Slicing... ${Math.round(st.slicingProgress * 100)}%`
            : `${st.totalLayers} layers · ${formatDuration(st.estimatedDurationSec)} · ${st.estimatedFilamentGrams.toFixed(1)} g`,
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-full',
          'data-testid': 'send-gcode-btn',
          'data-tour': 'send-gcode-btn',
          disabled: !canSend,
          text: 'Slice & Print',
          onClick: () => onSendToPrinter(),
        }),
        !LAB
          ? el('button', {
              type: 'button',
              className: 'btn btn-full',
              disabled: !st.compiledPlan?.gcode,
              text: 'Download .gcode',
              onClick: () => st.compiledPlan?.gcode && downloadTextFile(`${st.modelInfo.name.replace(/\s+/g, '_')}.gcode`, st.compiledPlan.gcode),
            })
          : null,
      ]),
    );
  };

  [
    'printerProcess',
    'selectedSampleId',
    'slicer',
    'modelInfo',
    'transform',
    'totalLayers',
    'slicingStatus',
    'slicingProgress',
    'supportGateBlocked',
    'compiledPlan',
  ].forEach((k) => store.subscribeKey(k, render));

  render();
  return { render };
}
