import { describe, expect, it } from 'vitest';
import type { PrinterPartMetadata } from './PrinterRig';
import { PartHoverTracker } from './partHoverTracker';

const NOZZLE_META: PrinterPartMetadata = {
  id: 'fdm-brass-nozzle',
  printerType: 'fdm',
  title: 'Machined Brass Nozzle',
  uses: 'Melts and deposits filament',
  printImpact: 'Controls bead width and melt stability',
};

const GALVO_META: PrinterPartMetadata = {
  id: 'sls-galvo-mirror',
  printerType: 'sls',
  title: 'X-Y Galvo Mirrors',
  uses: 'Deflects laser beam',
  printImpact: 'Maintains high scan speed repeatability',
};

describe('PartHoverTracker (click-to-inspect & threshold tracker)', () => {
  it('selects and switches parts immediately on click/tap', () => {
    const tracker = new PartHoverTracker(4000);
    const hit1 = tracker.select(NOZZLE_META, null, 200, 150);
    expect(hit1.changed).toBe(true);
    expect(hit1.active?.meta.id).toBe('fdm-brass-nozzle');

    const hit2 = tracker.select(GALVO_META, null, 240, 160);
    expect(hit2.changed).toBe(true);
    expect(hit2.active?.meta.id).toBe('sls-galvo-mirror');

    const miss = tracker.select(null, null, 0, 0);
    expect(miss.changed).toBe(true);
    expect(miss.active).toBeNull();
  });

  it('opens strictly after continuous >4000ms hover on the exact same part', () => {
    const tracker = new PartHoverTracker(4000);
    expect(tracker.update(1000, NOZZLE_META, null, 200, 150).active).toBeNull();
    expect(tracker.update(3000, NOZZLE_META, null, 202, 151).active).toBeNull();
    expect(tracker.update(5000, NOZZLE_META, null, 202, 151).active).toBeNull();

    const trigger = tracker.update(5001, NOZZLE_META, null, 204, 152);
    expect(trigger.changed).toBe(true);
    expect(trigger.active?.meta.id).toBe('fdm-brass-nozzle');
  });

  it('resets the 4s timer when hovering another part, leaving, orbiting, or closing', () => {
    const tracker = new PartHoverTracker(4000);
    tracker.update(1000, NOZZLE_META, null, 100, 100);
    tracker.update(4000, NOZZLE_META, null, 100, 100);

    // Switching to another part resets the 4s countdown
    tracker.update(4100, GALVO_META, null, 140, 110);
    expect(tracker.update(8000, GALVO_META, null, 140, 110).active).toBeNull();
    const after4s = tracker.update(8101, GALVO_META, null, 140, 110);
    expect(after4s.active?.meta.id).toBe('sls-galvo-mirror');

    // Dismissing with x hides until pointer moves away and re-enters
    expect(tracker.dismiss().changed).toBe(true);
    expect(tracker.update(14000, GALVO_META, null, 140, 110).active).toBeNull();

    // Pointer leave / orbit reset
    tracker.reset();
    expect(tracker.getActive()).toBeNull();
  });
});
