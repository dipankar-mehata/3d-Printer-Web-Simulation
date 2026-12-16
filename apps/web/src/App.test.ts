import { describe, expect, it } from 'vitest';
import { computeSabByteLength, DEFAULT_SLICER_PARAMS } from '@lab/protocol';

describe('web foundation', () => {
  it('links @lab/protocol defaults cleanly', () => {
    expect(DEFAULT_SLICER_PARAMS.layerHeightMm).toBe(0.2);
    expect(computeSabByteLength(64)).toBeGreaterThan(320);
  });
});
