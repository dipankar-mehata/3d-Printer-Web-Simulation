import { expect, test } from '@playwright/test';

test('Phase 3: Filament bead deposition, deterministic failure triggers & diagnostics feed', async ({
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

  // Open Telemetry & Diagnostics drawer
  await page.getByTestId('toggle-right-drawer').click();

  // Switch to Lab 2 (ABS & cold bed -> deterministic Corner Warping fault)
  await page.getByTestId('lab-selector').selectOption('lab-2-thermal-warping');
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();

  await expect(page.getByText(/Corner Warping Detected/i)).toBeVisible({ timeout: 20000 });

  // Switch to Lab 3 (Dual-Tower Retraction Test with low retraction -> Stringing fault)
  await page.getByTestId('lab-selector').selectOption('lab-3-retraction-stringing');
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();

  await expect(page.getByText(/Stringing \/ Oozing Across Travel Moves/i)).toBeVisible({
    timeout: 20000,
  });

  expect(errors).toEqual([]);
});
