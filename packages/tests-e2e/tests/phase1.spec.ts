import { expect, test } from '@playwright/test';

test('Phase 1: Dual-viewport studio UI, 3D printer rig, sample model loading, camera presets & axis jog', async ({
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
  expect(await page.getByTestId('model-studio-canvas').locator('canvas').count()).toBe(1);
  expect(await page.getByTestId('viewport-canvas-container').locator('canvas').count()).toBe(1);

  await page.getByTestId('sample-model-selector').selectOption('overhang-test');

  // Switch camera presets cleanly inside Printer Viewport
  await page.getByTestId('camera-nozzle').click();
  await page.getByTestId('camera-cross-section').click();
  await expect(page.getByText('Z-Clip:')).toBeVisible();
  await page.getByTestId('camera-isometric').click();

  // Jog X axis inside Printer Bed Level menu
  await page.getByTestId('machine-tab-bed').click();
  await page.getByTestId('jog-X-10').click();
  await expect(page.getByText(/XYZ \(120\.0, 110\.0, 15\.0\)/)).toBeVisible();

  await page.getByTestId('toggle-ai-drawer').click();
  await expect(page.getByText('Guardrailed AI Lab Assistant')).toBeVisible();

  expect(errors).toEqual([]);
});
