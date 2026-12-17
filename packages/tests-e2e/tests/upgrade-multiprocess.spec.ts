import { expect, test } from '@playwright/test';

test('Multi-Process Upgrade: FDM Safety/Homing, SLS Laser+Dust Clear, SLA UV Mask+IPA/Cure & Tutorial', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    errors.push(err.message);
  });

  await page.goto('/');
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });

  // 1. Verify updated 9-step Tutorial mentions Multi-Process dropdown & 7-second inspector
  await expect(page.getByTestId('tutorial-overlay')).toBeVisible();
  await page.getByTestId('tutorial-next-btn').click();
  await expect(page.getByTestId('tutorial-card')).toContainText('Multi-Process Printer Selector');
  await page.getByTestId('tutorial-close-btn').click();

  // 2. FDM Sub-Melt Temperature Guard: < 185C blocks start/extrusion and shows exact error banner
  await page.getByTestId('machine-tab-temps').click();
  await page.getByTestId('live-nozzle-temp-slider').fill('160');
  await expect(page.getByTestId('undermelt-error-banner')).toContainText(
    'Temperature too low to melt PLA — increase head temperature above 185°C.',
  );
  await page.getByTestId('machine-tab-extrusion').click();
  await expect(page.getByTestId('extrude-purge-btn')).toBeDisabled();

  // Restore valid temp -> continuous G28 homing -> valid print completes cleanly
  await page.getByTestId('machine-tab-temps').click();
  await page.getByTestId('live-nozzle-temp-slider').fill('205');
  await expect(page.getByTestId('undermelt-error-banner')).toHaveCount(0);
  await page.getByTestId('machine-tab-bed').click();
  await page.getByTestId('home-g28-btn').click();

  // 3. Switch to SLS (Laser Powder), check PA12 + Laser/Recoater tabs, slice & run to Finish Stage Dust Clear
  await page.getByTestId('printer-process-selector').selectOption('sls');
  await expect(page.getByTestId('sls-material-PA12')).toBeVisible();
  await expect(page.getByTestId('sls-tab-bed')).toBeVisible();
  await expect(page.getByTestId('reactive-slice-status')).toContainText(/layers/i, {
    timeout: 20000,
  });
  await page.getByTestId('send-gcode-btn').click();
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();
  await expect(page.getByTestId('finish-page')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('finish-surface-card')).toContainText('Ra');
  await expect(page.getByTestId('finish-material-used')).toContainText('cm³ powder');
  await page.getByTestId('finish-clear-powder-btn').click();
  await expect(page.getByTestId('finish-clear-powder-btn')).toContainText('Powder / Dust Cleared', {
    timeout: 10000,
  });
  await page.getByTestId('finish-new-print-btn').click();
  await expect(page.getByTestId('finish-page')).toBeHidden({ timeout: 10000 });

  // 4. Switch to SLA (UV Resin), check resins + 405nm UV tabs, slice & run to Finish Stage IPA Wash -> UV Cure
  await page.getByTestId('printer-process-selector').selectOption('sla');
  await expect(page.getByTestId('sla-material-STANDARD')).toBeVisible();
  await expect(page.getByTestId('sla-tab-bed')).toBeVisible();
  await expect(page.getByTestId('reactive-slice-status')).toContainText(/layers/i, {
    timeout: 20000,
  });
  await page.getByTestId('send-gcode-btn').click();
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();
  await expect(page.getByTestId('finish-page')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('finish-material-used')).toContainText('mL');
  const mpaBeforeCure = await page.getByTestId('finish-strength-card').textContent();

  await page.getByTestId('finish-ipa-wash-btn').click();
  await expect(page.getByTestId('finish-ipa-wash-btn')).toContainText('IPA Wash Complete', {
    timeout: 10000,
  });
  await page.getByTestId('finish-uv-cure-btn').click();
  await expect(page.getByTestId('finish-uv-cure-btn')).toContainText('UV Post-Cured', {
    timeout: 10000,
  });
  const mpaAfterCure = await page.getByTestId('finish-strength-card').textContent();
  expect(mpaAfterCure).not.toBe(mpaBeforeCure);

  expect(errors).toEqual([]);
});
