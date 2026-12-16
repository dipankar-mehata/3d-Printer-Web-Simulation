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

  await page.addInitScript(() => localStorage.setItem('vlab_tutorial_completed', 'true'));
  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });

  await page.getByTestId('toggle-right-drawer').click();
  await page.getByTestId('lab-selector').selectOption('lab-1-bed-leveling');
  await page.getByTestId('machine-tab-bed').click();
  await page.getByTestId('home-g28-btn').click();
  await page.getByTestId('probe-g29-btn').click();

  // Calibrate via Paper Test (resets zOffsetMm = 0.00 -> passes [-0.08, +0.05] objective + triggers 4s Success flash)
  await page.getByTestId('paper-test-verify-btn').click();
  await expect(page.getByTestId('paper-test-success')).toBeVisible();

  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();

  await expect(page.getByTestId('lab-pass-badge')).toContainText('4/4 PASS', { timeout: 20000 });

  expect(errors).toEqual([]);
});
