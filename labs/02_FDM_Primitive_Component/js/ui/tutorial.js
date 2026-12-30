import { clearChildren, el } from '../core/dom.js';
import { storageGet, storageSet } from '../core/storage.js';

const TUTORIAL_STEPS = [
  {
    title: 'Dual-Viewport Workspace & Draggable PiP',
    selector: '[data-testid="model-pane"]',
    body: 'Model & Slicer Studio stays on the left while the live 3D Printer stays in a freely draggable PiP window. Maximize either viewport anytime.',
  },
  {
    title: 'Process Selector (FDM, SLS, SLA)',
    selector: '[data-testid="process-select"]',
    body: 'Switch seamlessly between FDM (Filament), SLS (Laser Powder), and SLA (405 nm UV Resin) rigs with dedicated physics and post-processing.',
  },
  {
    title: 'Defaults, Multi-Object Create & Heavy Import',
    selector: '[data-tour="source-tabs"]',
    body: 'Use built-in benchmarks, build parametric assemblies, or import STL/OBJ/3MF/GLB/G-code files off-thread.',
  },
  {
    title: 'Layer Height, Infill & Support Gate',
    selector: '[data-tour="slicer-card"]',
    body: 'Adjust layer height, Grid/Honeycomb/Gyroid infill density (0–100%), and angle (0–180°). Overhangs > 45° prompt mandatory supports.',
  },
  {
    title: 'Top-Right Blender-Style XYZ Globe',
    selector: '[data-testid="studio-xyz-globe"]',
    body: 'Windows/Mac: Left-drag rotate, Right-drag pan, Scroll zoom. Mobile: 1-finger rotate, 2-finger pinch/pan. Click or drag the XYZ globe (incl. -Y).',
  },
  {
    title: 'Send to Printer & Tap-to-Inspect Parts',
    selector: '[data-testid="send-gcode-btn"]',
    body: 'Send your single-pass slice directly to the active printer. Tap or click any FDM/SLS/SLA part to highlight it and inspect its role & working.',
  },
];

export function mountTutorial(store, opts = {}) {
  const labSteps = window.LAB_CONFIG?.tutorialSteps;
  const steps = Array.isArray(labSteps) && labSteps.length > 0 ? labSteps : TUTORIAL_STEPS;
  const onRestartToStart = typeof opts.onRestartToStart === 'function' ? opts.onRestartToStart : null;

  const overlay = el('div', { className: 'spotlight-overlay hidden', 'data-testid': 'tutorial-overlay' });
  const maskTop = el('div', { className: 'spotlight-mask' });
  const maskBot = el('div', { className: 'spotlight-mask' });
  const maskLeft = el('div', { className: 'spotlight-mask' });
  const maskRight = el('div', { className: 'spotlight-mask' });
  const ring = el('div', { className: 'spotlight-ring' });
  const card = el('div', { className: 'spotlight-card', 'data-testid': 'tutorial-card' });
  const closeBtn = el('button', {
    type: 'button',
    className: 'icon-btn spotlight-close-global touch-target',
    title: 'Close Tutorial',
    text: '×',
    onClick: () => close(true),
  });
  overlay.append(maskTop, maskBot, maskLeft, maskRight, ring, card, closeBtn);
  document.body.appendChild(overlay);

  const close = (markSeen) => {
    if (markSeen) storageSet('tutorialSeen', '1');
    store.setState({ tutorialOpen: false });
  };

  const positionMasks = (rect) => {
    if (!rect || rect.width < 2 || rect.height < 2) {
      maskTop.style.cssText = 'display:block;inset:0;';
      maskBot.style.cssText = 'display:none;';
      maskLeft.style.cssText = 'display:none;';
      maskRight.style.cssText = 'display:none;';
      ring.style.display = 'none';
      return;
    }
    const pad = 4;
    const l = Math.max(2, rect.left - pad);
    const t = Math.max(2, rect.top - pad);
    const w = Math.min(window.innerWidth - l - 2, rect.width + pad * 2);
    const h = Math.min(window.innerHeight - t - 2, rect.height + pad * 2);

    maskTop.style.cssText = `display:block;left:0;right:0;top:0;height:${t}px;`;
    maskBot.style.cssText = `display:block;left:0;right:0;bottom:0;top:${t + h}px;`;
    maskLeft.style.cssText = `display:block;left:0;top:${t}px;height:${h}px;width:${l}px;`;
    maskRight.style.cssText = `display:block;right:0;top:${t}px;height:${h}px;left:${l + w}px;`;
    ring.style.cssText = `display:block;left:${l}px;top:${t}px;width:${w}px;height:${h}px;`;
  };

  const placeCardWithoutCutoff = (rect) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 12;
    // Measure actual rendered card size so no line or Next button ever clips
    card.style.left = '0px';
    card.style.top = '0px';
    const cw = Math.min(vw - margin * 2, Math.max(240, card.offsetWidth || 340));
    const ch = Math.min(vh - margin * 2, Math.max(120, card.offsetHeight || 180));

    let left = (vw - cw) * 0.5;
    let top = Math.max(margin, (vh - ch) * 0.35);

    if (rect && rect.width > 2 && rect.height > 2) {
      const spaceBelow = vh - rect.bottom - margin - gap;
      const spaceAbove = rect.top - margin - gap;
      const spaceRight = vw - rect.right - margin - gap;
      const spaceLeft = rect.left - margin - gap;

      if (spaceBelow >= ch) {
        top = rect.bottom + gap;
        left = rect.left;
      } else if (spaceAbove >= ch) {
        top = rect.top - ch - gap;
        left = rect.left;
      } else if (spaceRight >= cw) {
        left = rect.right + gap;
        top = rect.top;
      } else if (spaceLeft >= cw) {
        left = rect.left - cw - gap;
        top = rect.top;
      } else {
        // Center comfortably in viewport on tiny screens
        left = (vw - cw) * 0.5;
        top = Math.max(margin, vh - ch - margin);
      }
    }

    left = Math.max(margin, Math.min(vw - cw - margin, left));
    top = Math.max(margin, Math.min(vh - ch - margin, top));
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  };

  const render = () => {
    const st = store.getState();
    const open = st.tutorialOpen && !st.activeLabId;
    overlay.classList.toggle('hidden', !open);
    if (!open) return;

    const idx = Math.max(0, Math.min(steps.length - 1, st.tutorialStep));
    const step = steps[idx];
    const targetEl = step.selector ? document.querySelector(step.selector) : null;
    if (targetEl && typeof targetEl.scrollIntoView === 'function') {
      targetEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const rect = targetEl ? targetEl.getBoundingClientRect() : null;
    positionMasks(rect);

    clearChildren(card);
    card.append(
      el('div', { className: 'field-row', style: 'font-size:10px;color:var(--text-secondary);margin-bottom:6px;font-weight:700;text-transform:uppercase;' }, [
        el('span', { text: `Step ${idx + 1} of ${steps.length}` }),
        el('button', { type: 'button', className: 'btn', style: 'height:22px;padding:0 6px;', text: 'Skip', onClick: () => close(true) }),
      ]),
      el('div', { style: 'font-size:13px;font-weight:700;margin-bottom:5px;', text: step.title }),
      el('p', { style: 'margin:0 0 12px;font-size:11.5px;color:var(--text-secondary);line-height:1.48;', text: step.body || step.text || '' }),
      el('div', { className: 'field-row' }, [
        el('button', {
          type: 'button',
          className: 'btn',
          disabled: idx === 0,
          text: 'Back',
          onClick: () => store.setState({ tutorialStep: Math.max(0, idx - 1) }),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: idx === steps.length - 1 ? 'Finish' : 'Next',
          onClick: () => {
            if (idx >= steps.length - 1) close(true);
            else store.setState({ tutorialStep: idx + 1 });
          },
        }),
      ]),
    );

    placeCardWithoutCutoff(rect);
  };

  window.addEventListener('resize', render);
  store.subscribeKey('tutorialOpen', render);
  store.subscribeKey('tutorialStep', render);
  store.subscribeKey('activeLabId', render);

  const openFromStart = () => {
    if (onRestartToStart) onRestartToStart();
    // Allow layout DOM changes to flush before measuring spotlight target rects
    window.setTimeout(() => {
      store.setState({ tutorialOpen: true, tutorialStep: 0 });
    }, 60);
  };

  if (!window.LAB_CONFIG?.constructionMode && !store.getState().activeLabId && ((Array.isArray(labSteps) && labSteps.length > 0) || storageGet('tutorialSeen', '0') !== '1')) {
    window.setTimeout(() => store.setState({ tutorialOpen: true, tutorialStep: 0 }), 120);
  }
  return { open: openFromStart, close };
}
