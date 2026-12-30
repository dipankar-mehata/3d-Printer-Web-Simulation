import { LIFECYCLE, LIFECYCLE_LABELS, POLYMER_PROFILES } from '../core/constants.js';
import { clearChildren, el } from '../core/dom.js';
import { simFrameRef } from '../core/store.js';

export function mountPrinterDock({ dockEl, store, simWorker, printerViewport, onResetPrinter }) {
  let activeTab = 'none';

  const render = () => {
    const st = store.getState();
    const isFinish = st.activeMainView === 'finish' && st.postPrintStage !== 'none';
    dockEl.classList.toggle('hidden', isFinish);
    if (isFinish) return;

    clearChildren(dockEl);
    const proc = st.printerProcess;
    const poly = POLYMER_PROFILES[st.slicer.polymer] || POLYMER_PROFILES.PLA;

    // 1. Machine Tabs (FDM / SLS / SLA) — shown in full sandbox mode or when explicitly enabled
    const showMachineTabs = !window.LAB_CONFIG || Boolean(window.LAB_CONFIG.controls?.includes('machineTabs'));
    if (showMachineTabs) {
      const tabs =
        proc === 'sls'
          ? [['laser', 'Laser'], ['preheat', 'Pre-Heat'], ['recoater', 'Recoater']]
          : proc === 'sla'
            ? [['uv', '405nm UV'], ['lift', 'Lift & Peel'], ['hood', 'UV Hood']]
            : [['bed', 'Bed Level'], ['temps', 'Temps'], ['extrusion', 'Extrusion'], ['cooling', 'Cooling']];

      dockEl.appendChild(
        el('div', { className: 'dock-row' }, [
          el('div', { className: 'seg-group', 'data-tour': 'machine-tabs' }, tabs.map(([id, label]) =>
            el('button', {
              type: 'button',
              className: `tab-btn ${activeTab === id ? 'active' : ''}`,
              text: label,
              onClick: () => { activeTab = activeTab === id ? 'none' : id; render(); },
            }),
          )),
          el('button', {
            type: 'button',
            className: 'btn',
            text: 'Reset Printer',
            onClick: onResetPrinter,
          }),
        ]),
      );
    }

    // 2. Active Tab Body
    if (proc === 'fdm' && showMachineTabs && activeTab === 'bed') {
      const c = st.machine.bedCornerOffsets;
      dockEl.appendChild(
        el('div', { className: 'panel-card' }, [
          el('div', { className: 'dock-row' }, [
            el('button', { type: 'button', className: 'btn', text: 'Home (G28)', onClick: () => simWorker.postMessage({ type: 'RUN_CALIBRATION', mode: 'home' }) }),
            el('button', { type: 'button', className: 'btn', text: 'Probe (G29)', onClick: () => simWorker.postMessage({ type: 'RUN_CALIBRATION', mode: 'g29_probe' }) }),
            el('button', {
              type: 'button',
              className: 'btn btn-primary',
              text: 'Paper Test',
              onClick: () => {
                store.setState({
                  machine: { ...store.getState().machine, manualLevelingCompleted: true },
                  paperTestSuccessAt: performance.now(),
                });
                window.setTimeout(() => {
                  if (performance.now() - store.getState().paperTestSuccessAt >= 3900) {
                    store.setState({ paperTestSuccessAt: 0 });
                  }
                }, 4000);
              },
            }),
          ]),
          el('div', { className: 'field-grid-2' }, [
            ['frontLeftMm', 'FL Corner'], ['frontRightMm', 'FR Corner'],
            ['backLeftMm', 'BL Corner'], ['backRightMm', 'BR Corner'],
          ].map(([key, label]) =>
            el('label', { className: 'field-label' }, [
              el('div', { className: 'field-row' }, [
                el('span', { text: label }),
                el('span', { className: 'mono tabular-nums', text: `${c[key].toFixed(2)} mm` }),
              ]),
              el('input', {
                type: 'range', className: 'range-input', min: -0.4, max: 0.4, step: 0.05, value: c[key],
                onInput: (e) => {
                  const val = Number.parseFloat(e.target.value);
                  store.setState({
                    machine: { ...store.getState().machine, bedCornerOffsets: { ...store.getState().machine.bedCornerOffsets, [key]: val } },
                  });
                },
              }),
            ]),
          )),
        ]),
      );
    } else if (proc === 'fdm' && activeTab === 'temps') {
      dockEl.appendChild(
        el('div', { className: 'panel-card field-grid-2' }, [
          el('label', { className: 'field-label' }, [
            el('div', { className: 'field-row' }, [el('span', { text: 'Nozzle Temp' }), el('span', { className: 'mono', text: `${st.slicer.nozzleTempC}°C` })]),
            el('input', {
              type: 'range', className: 'range-input', min: 150, max: 290, step: 5, value: st.slicer.nozzleTempC,
              onInput: (e) => {
                const nextS = { ...store.getState().slicer, nozzleTempC: Number.parseInt(e.target.value, 10) };
                store.setState({ slicer: nextS });
                simWorker.postMessage({ type: 'SET_CONFIG', slicer: nextS });
              },
            }),
          ]),
          el('label', { className: 'field-label' }, [
            el('div', { className: 'field-row' }, [el('span', { text: 'Bed Temp' }), el('span', { className: 'mono', text: `${st.slicer.bedTempC}°C` })]),
            el('input', {
              type: 'range', className: 'range-input', min: 25, max: 135, step: 5, value: st.slicer.bedTempC,
              onInput: (e) => {
                const nextS = { ...store.getState().slicer, bedTempC: Number.parseInt(e.target.value, 10) };
                store.setState({ slicer: nextS });
                simWorker.postMessage({ type: 'SET_CONFIG', slicer: nextS });
              },
            }),
          ]),
        ]),
      );
    } else if (proc === 'fdm' && activeTab === 'extrusion') {
      const tooCold = st.slicer.nozzleTempC < poly.minMeltNozzleTemp;
      dockEl.appendChild(
        el('div', { className: 'panel-card dock-row' }, [
          el('button', { type: 'button', className: 'btn', disabled: tooCold, text: 'Extrude +10mm', onClick: () => simWorker.postMessage({ type: 'JOG', axis: 'E', deltaMm: 10 }) }),
          el('button', { type: 'button', className: 'btn', disabled: tooCold, text: 'Retract -5mm', onClick: () => simWorker.postMessage({ type: 'JOG', axis: 'E', deltaMm: -5 }) }),
          tooCold ? el('span', { style: 'color:var(--danger);font-size:10.5px;font-weight:700;', text: `Cold (<${poly.minMeltNozzleTemp}°C)` }) : null,
        ]),
      );
    } else if (proc === 'fdm' && activeTab === 'cooling') {
      dockEl.appendChild(
        el('div', { className: 'panel-card dock-row' }, [
          el('label', { className: 'field-label', style: 'flex:1;' }, [
            el('div', { className: 'field-row' }, [el('span', { text: 'Part Cooling Fan' }), el('span', { className: 'mono', text: `${st.slicer.fanPercent}%` })]),
            el('input', {
              type: 'range', className: 'range-input', min: 0, max: 100, step: 5, value: st.slicer.fanPercent,
              onInput: (e) => {
                const nextS = { ...store.getState().slicer, fanPercent: Number.parseInt(e.target.value, 10) };
                store.setState({ slicer: nextS });
                simWorker.postMessage({ type: 'SET_CONFIG', slicer: nextS });
              },
            }),
          ]),
        ]),
      );
    } else if (proc === 'sla' && activeTab === 'uv') {
      dockEl.appendChild(
        el('div', { className: 'panel-card dock-row' }, [
          el('button', {
            type: 'button',
            className: `btn ${st.slaConfig.uvTestActive ? 'btn-primary' : ''}`,
            text: st.slaConfig.uvTestActive ? 'Stop UV Mask Test' : 'Run UV Mask Test',
            onClick: () => {
              const next = { ...st.slaConfig, uvTestActive: !st.slaConfig.uvTestActive };
              store.setState({ slaConfig: next });
              simWorker.postMessage({ type: 'SET_CONFIG', slaConfig: next });
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn',
            text: st.slaConfig.uvHoodClosed ? 'Open UV Hood' : 'Close UV Hood',
            onClick: () => {
              store.setState({ slaConfig: { ...st.slaConfig, uvHoodClosed: !st.slaConfig.uvHoodClosed } });
            },
          }),
        ]),
      );
    } else if (proc === 'sls' && activeTab === 'laser') {
      dockEl.appendChild(
        el('div', { className: 'panel-card' }, [
          el('label', { className: 'field-label' }, [
            el('div', { className: 'field-row' }, [el('span', { text: 'Laser Power' }), el('span', { className: 'mono', text: `${st.slsConfig.laserPowerW} W` })]),
            el('input', {
              type: 'range', className: 'range-input', min: 15, max: 400, step: 5, value: st.slsConfig.laserPowerW,
              onInput: (e) => {
                const next = { ...st.slsConfig, laserPowerW: Number.parseInt(e.target.value, 10) };
                store.setState({ slsConfig: next });
                simWorker.postMessage({ type: 'SET_CONFIG', slsConfig: next });
              },
            }),
          ]),
        ]),
      );
    }

    // 3. Playback, Speed & Deterministic Layer Scrubber
    const underMelt = proc === 'fdm' && st.slicer.nozzleTempC < poly.minMeltNozzleTemp;
    const printDisabled = underMelt || st.supportGateBlocked || !st.modelInfo.inBounds || st.totalLayers === 0;
    dockEl.appendChild(
      el('div', { className: 'dock-row' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          'data-testid': 'bottom-play-btn',
          disabled: !st.playing && printDisabled,
          text: st.playing ? 'Pause' : 'Start Print',
          onClick: () => {
            const nextPlay = !st.playing;
            store.setState({ playing: nextPlay });
            simWorker.postMessage({ type: 'PLAYBACK', playing: nextPlay, speedMultiplier: st.speedMultiplier });
          },
        }),
        el('div', { className: 'seg-group' }, [1, 10, 50, 100].map((spd) =>
          el('button', {
            type: 'button',
            className: `tab-btn ${st.speedMultiplier === spd ? 'active' : ''}`,
            style: 'padding:0 6px;',
            text: `${spd}x`,
            onClick: () => {
              store.setState({ speedMultiplier: spd });
              simWorker.postMessage({ type: 'PLAYBACK', playing: st.playing, speedMultiplier: spd });
            },
          }),
        )),
        el('div', { className: 'scrubber-group' }, [
          el('span', { className: 'mono tabular-nums', style: 'font-size:10.5px;white-space:nowrap;', text: `L${st.currentLayer}/${st.totalLayers}` }),
          el('input', {
            type: 'range',
            className: 'range-input',
            min: 0,
            max: Math.max(1, st.totalLayers),
            value: st.currentLayer,
            onInput: (e) => {
              const target = Number.parseInt(e.target.value, 10);
              simFrameRef.scrubEpoch++;
              store.setState({ currentLayer: target });
              simWorker.postMessage({ type: 'SCRUB_LAYER', layer: target });
              if (printerViewport.activePlan) {
                const seg = target <= 0 ? 0 : (printerViewport.activePlan.layerEndSegment[target - 1] ?? 0) + 1;
                printerViewport.partPool.revealUpToSeg(seg);
                printerViewport.supportPool.revealUpToSeg(seg);
              }
            },
          }),
          el('span', { className: 'badge', text: LIFECYCLE_LABELS[st.lifecycleState] || 'Idle' }),
        ]),
        !showMachineTabs
          ? el('button', { type: 'button', className: 'btn', text: 'Reset', onClick: onResetPrinter })
          : null,
      ]),
    );
  };

  [
    'printerProcess',
    'activeMainView',
    'postPrintStage',
    'playing',
    'speedMultiplier',
    'lifecycleState',
    'currentLayer',
    'totalLayers',
    'slicer',
    'machine',
    'slsConfig',
    'slaConfig',
    'supportGateBlocked',
    'modelInfo',
  ].forEach((k) => store.subscribeKey(k, render));

  render();
  return { render };
}
