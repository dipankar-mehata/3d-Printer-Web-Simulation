import { expect, test } from '@playwright/test';

test('Production Upgrade E2E: Dark mode, Tutorial, Dual-Viewport PiP, Parametric Create, Honeycomb+Angle, Overheat, & Finish Page', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    errors.push(err.message);
  });

  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });

  // 1. Tutorial auto-runs on first visit & closes via top-right × button; replays via Tutorial button
  await expect(page.getByTestId('tutorial-overlay')).toBeVisible();
  await page.getByTestId('tutorial-next-btn').click();
  await expect(page.getByTestId('tutorial-card')).toContainText('Step 2 of 9');
  await page.getByTestId('tutorial-close-btn').click();
  await expect(page.getByTestId('tutorial-overlay')).toBeHidden();
  await page.getByTestId('tutorial-btn').click();
  await expect(page.getByTestId('tutorial-overlay')).toBeVisible();
  await page.getByTestId('tutorial-close-btn').click();

  // 2. Cleanups verified: NO TPU, NO Travel button, NO Bed Adhesion selector
  await expect(page.getByTestId('polymer-TPU')).toHaveCount(0);
  await expect(page.getByTestId('toggle-travel-filter')).toHaveCount(0);
  await expect(page.getByText(/Bed Adhesion/i)).toHaveCount(0);

  // 3. Light/Dark Mode toggle updates data-theme & html.dark cleanly
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.getByTestId('theme-toggle-btn').click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('theme-toggle-btn').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // 4. Dual-Viewport + Maximize + Freely Draggable Clamped Floating PiP Swap/Restore
  await expect(page.getByTestId('model-studio-pane')).toBeVisible();
  await expect(page.getByTestId('printer-viewport-pane')).toBeVisible();
  await page.getByTestId('maximize-model-btn').click();
  await expect(page.getByTestId('pip-window')).toBeVisible();

  const handleBoxBefore = await page.getByTestId('pip-drag-handle').boundingBox();
  expect(handleBoxBefore).not.toBeNull();
  if (handleBoxBefore) {
    const startX = handleBoxBefore.x + 60;
    const startY = handleBoxBefore.y + handleBoxBefore.height * 0.5;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 180, startY - 120, { steps: 8 });
    await page.mouse.up();
    const boxAfterDrag = await page.getByTestId('pip-window').boundingBox();
    expect(boxAfterDrag).not.toBeNull();
    expect(boxAfterDrag!.x).toBeLessThan(handleBoxBefore.x - 40);
    expect(boxAfterDrag!.y).toBeLessThan(handleBoxBefore.y - 40);
    expect(boxAfterDrag!.x).toBeGreaterThanOrEqual(8);
    expect(boxAfterDrag!.y).toBeGreaterThanOrEqual(60);
  }

  await page.getByTestId('pip-swap-btn').click();
  await expect(page.getByTestId('pip-window')).toContainText('PiP: Model Studio');
  await page.getByTestId('pip-restore-btn').click();

  // 5. Multi-Object 3D Model Creator + Solid/Hole CSG Boolean + Undo + Honeycomb + Draft + Supports -> Send G-Code
  await page.getByTestId('source-tab-create').click();
  await expect(page.getByTestId('multi-object-creator')).toBeVisible();
  await page.getByTestId('create-shape-arch').click();
  await page.getByTestId('creator-add-hole-btn').click();
  await expect(page.getByTestId('creator-objects-list')).toContainText('Cylinder Hole');
  await page.getByTestId('boolean-subtract-btn').click();
  await page.getByTestId('creator-undo-btn').click();
  await page.getByTestId('quality-fine').click();
  await expect(page.getByTestId('reactive-slice-status')).toContainText(/layers/i, {
    timeout: 20000,
  });
  const fineStatusText = (await page.getByTestId('reactive-slice-status').textContent()) ?? '';
  await page.getByTestId('quality-draft').click();
  await expect(page.getByTestId('reactive-slice-status')).not.toHaveText(fineStatusText, {
    timeout: 20000,
  });
  await page.getByTestId('infill-pattern-honeycomb').click();
  await expect(page.getByTestId('preview-slices-toggle')).toContainText('Slices');
  await page.getByTestId('infill-density-slider').fill('15');
  await expect(page.getByTestId('reactive-slice-status')).toContainText(/layers/i, {
    timeout: 20000,
  });
  const sparseText = (await page.getByTestId('reactive-slice-status').textContent()) ?? '';
  await page.getByTestId('infill-density-slider').fill('80');
  await expect(page.getByTestId('reactive-slice-status')).not.toHaveText(sparseText, {
    timeout: 20000,
  });
  await page.getByTestId('infill-angle-slider').fill('90');
  await page.getByTestId('tree-supports-toggle').click();
  await expect(page.getByTestId('reactive-slice-status')).toContainText(/layers/i, {
    timeout: 20000,
  });
  await page.getByTestId('send-gcode-btn').click();

  // 6. Paper test 4-sec Success flash + 0% Fan Temp Check + Live Overheat warning
  await page.getByTestId('machine-tab-bed').click();
  await page.getByTestId('paper-test-verify-btn').click();
  await expect(page.getByTestId('paper-test-success')).toBeVisible();

  await page.getByTestId('machine-tab-cooling').click();
  await page.getByTestId('live-fan-slider').fill('0');

  await page.getByTestId('machine-tab-temps').click();
  await page.getByTestId('live-nozzle-temp-slider').fill('275');
  await expect(page.getByTestId('overheat-warning-banner')).toBeVisible();
  await page.getByTestId('live-nozzle-temp-slider').fill('205');

  // Verify Telemetry drawer docks cleanly on desktop without overlapping Viewport B controls
  await page.getByTestId('toggle-right-drawer').click();
  await expect(page.getByTestId('telemetry-drawer')).toBeVisible();
  const teleBox = await page.getByTestId('telemetry-drawer').boundingBox();
  const maxPrinterBtnBox = await page.getByTestId('maximize-printer-btn').boundingBox();
  expect(teleBox).not.toBeNull();
  expect(maxPrinterBtnBox).not.toBeNull();
  expect(maxPrinterBtnBox!.x + maxPrinterBtnBox!.width).toBeLessThanOrEqual(teleBox!.x + 2);
  await page.getByTestId('toggle-right-drawer').click();

  // Test mid-print setting change banner ("Settings Changed — Re-Send to Printer") then complete print at 100x
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();
  await page.getByTestId('infill-angle-slider').fill('35');
  await expect(page.getByTestId('settings-changed-banner')).toBeVisible({ timeout: 10000 });
  await page.getByTestId('resend-to-printer-btn').click();
  await expect(page.getByTestId('settings-changed-banner')).toBeHidden({ timeout: 10000 });
  await page.getByTestId('sim-play-btn').click();
  await expect(page.getByTestId('finish-page')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('finish-quality-card')).toContainText('%');
  await expect(page.getByTestId('finish-strength-card')).toBeVisible();
  await expect(page.getByTestId('finish-time-card')).toBeVisible();

  // Float & Drag End Result Analysis, then Dock back
  await page.getByTestId('finish-float-btn').click();
  const floatHandleBefore = await page.getByTestId('finish-drag-handle').boundingBox();
  expect(floatHandleBefore).not.toBeNull();
  if (floatHandleBefore) {
    const sx = floatHandleBefore.x + 80;
    const sy = floatHandleBefore.y + 12;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 140, sy + 70, { steps: 6 });
    await page.mouse.up();
    const floatAfter = await page.getByTestId('finish-page').boundingBox();
    expect(floatAfter!.x).toBeGreaterThan(floatHandleBefore.x + 40);
  }
  await page.getByTestId('finish-float-btn').click(); // Dock back

  // Cut (x) removes End Result Analysis while keeping finished part on bed -> Reopen via Show Analysis -> Auto-dismiss on view change
  await page.getByTestId('finish-cut-btn').click();
  await expect(page.getByTestId('finish-page')).toBeHidden();
  await page.getByTestId('show-analysis-btn').click();
  await expect(page.getByTestId('finish-page')).toBeVisible();
  await page.getByTestId('maximize-printer-btn').click();
  await expect(page.getByTestId('finish-page')).toBeHidden();
  await page.getByTestId('pip-restore-btn').click();
  await page.getByTestId('show-analysis-btn').click();
  await expect(page.getByTestId('finish-page')).toBeVisible();

  await page.getByTestId('finish-new-print-btn').click({ force: true });
  await expect(page.getByTestId('finish-page')).toBeHidden({ timeout: 10000 });

  expect(errors).toEqual([]);
});

test('Responsive Zero-Overlap Check on Tablet (820x1180) and Mobile (390x844)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });
  if (await page.getByTestId('tutorial-overlay').isVisible()) {
    await page.getByTestId('tutorial-close-btn').click();
  }
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(hasHorizontalOverflow).toBe(false);

  // Mutually exclusive drawers on narrow viewports
  await page.getByTestId('toggle-right-drawer').click();
  await expect(page.getByTestId('telemetry-drawer')).toBeVisible();
  await page.getByTestId('toggle-ai-drawer').click();
  await expect(page.getByTestId('chatbot-drawer')).toBeVisible();
  await expect(page.getByTestId('telemetry-drawer')).toBeHidden();

  await page.setViewportSize({ width: 820, height: 1180 });
  const tabletOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(tabletOverflow).toBe(false);
});

test('Off-Thread Heavy Binary STL (180k Triangles) Loads & Slices Cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });
  if (await page.getByTestId('tutorial-overlay').isVisible()) {
    await page.getByTestId('tutorial-close-btn').click();
  }

  // Construct an authentic 180,000-triangle (~9 MB) Binary STL cylinder (1500 sides x 60 bands x 2 tris)
  const sides = 1500;
  const bands = 60;
  const triCount = sides * bands * 2;
  const buf = Buffer.alloc(84 + triCount * 50);
  buf.writeUInt32LE(triCount, 80);
  let tIdx = 0;
  const writeTri = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
  ) => {
    const off = 84 + tIdx * 50;
    tIdx += 1;
    buf.writeFloatLE(0, off + 8);
    buf.writeFloatLE(x0, off + 12); buf.writeFloatLE(y0, off + 16); buf.writeFloatLE(z0, off + 20);
    buf.writeFloatLE(x1, off + 24); buf.writeFloatLE(y1, off + 28); buf.writeFloatLE(z1, off + 32);
    buf.writeFloatLE(x2, off + 36); buf.writeFloatLE(y2, off + 40); buf.writeFloatLE(z2, off + 44);
  };
  for (let b = 0; b < bands; b++) {
    const z0 = (b / bands) * 12;
    const z1 = ((b + 1) / bands) * 12;
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2;
      const a1 = (((s + 1) % sides) / sides) * Math.PI * 2;
      const x0 = Math.cos(a0) * 14, y0 = Math.sin(a0) * 14;
      const x1 = Math.cos(a1) * 14, y1 = Math.sin(a1) * 14;
      writeTri(x0, y0, z0, x1, y1, z0, x1, y1, z1);
      writeTri(x0, y0, z0, x1, y1, z1, x0, y0, z1);
    }
  }

  await page.getByTestId('model-file-input').setInputFiles({
    name: 'heavy_scan_180k.stl',
    mimeType: 'application/octet-stream',
    buffer: buf,
  });

  await expect(page.getByTestId('reactive-slice-status')).toContainText(/layers/i, {
    timeout: 45000,
  });
  expect(errors).toEqual([]);
});
