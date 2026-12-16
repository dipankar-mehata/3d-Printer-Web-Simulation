import { expect, test } from '@playwright/test';

test('Phase 7: Cross-browser Lab 1 end-to-end calibration, reactive slice & print verification', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    errors.push(err.message);
  });

  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });

  // Open Telemetry drawer to inspect Lab 1 objectives
  await page.getByTestId('toggle-right-drawer').click();
  await page.getByTestId('lab-selector').selectOption('lab-1-bed-leveling');
  await page.getByTestId('tab-advanced').click();
  await page.getByTestId('home-g28-btn').click();
  await page.getByTestId('probe-g29-btn').click();

  // Lab 1 starts with zOffsetMm = +0.28; step down 6x (-0.05) -> -0.02 mm
  const minus05 = page.getByRole('button', { name: '-0.05', exact: true });
  for (let i = 0; i < 6; i++) {
    await minus05.click();
  }
  await expect(page.getByTestId('z-offset-readout')).toHaveText('-0.02 mm');

  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();

  await expect(page.getByTestId('lab-pass-badge')).toContainText('4/4 PASS', { timeout: 20000 });

  expect(errors).toEqual([]);
});
