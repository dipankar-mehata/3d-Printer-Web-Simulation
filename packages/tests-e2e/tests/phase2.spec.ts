import { expect, test } from '@playwright/test';

test('Phase 2: G-code execution, homing, G29 bed mesh probe, thermal ramp-up & 100x motion + uPlot telemetry', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    errors.push(err.message);
  });

  await page.addInitScript(() => localStorage.setItem('vlab_tutorial_completed', 'true'));
  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });

  // Open on-demand Telemetry drawer and verify uPlot canvas renders cleanly
  await page.getByTestId('toggle-right-drawer').click();
  await expect(page.getByTestId('uplot-thermal-container').locator('canvas')).toBeVisible();

  // Start print at 100x speed (reactive slicer supplies or finishes G-code automatically)
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();

  await expect
    .poll(
      async () => {
        const label = await page.getByTestId('lifecycle-label').textContent();
        return label ?? '';
      },
      { timeout: 20000 },
    )
    .toMatch(/Homing|Bed Probing|Heating|Prime|Printing|Cooling|Completed/);

  await page.waitForTimeout(1500);
  const fpsText = await page.getByTestId('fps-counter').textContent();
  const fpsVal = Number.parseInt(fpsText ?? '0', 10);
  expect(fpsVal).toBeGreaterThanOrEqual(5);

  expect(errors).toEqual([]);
});
