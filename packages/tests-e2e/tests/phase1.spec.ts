import { expect, test } from '@playwright/test';

test('Phase 1: Light studio UI, 3D printer rig, sample model loading, overhang analysis, camera presets & axis jog', async ({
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

  // Renderer initializes (WebGPU or WebGL2 fallback) and full-bleed canvas renders
  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });
  const canvasCount = await page.getByTestId('viewport-canvas-container').locator('canvas').count();
  expect(canvasCount).toBe(1);

  // Switch sample model in Simple tab and check overhang metric & manual jog under Advanced tab
  await page.getByTestId('sample-model-selector').selectOption('overhang-test');
  await page.getByTestId('tab-advanced').click();
  await expect(page.getByTestId('overhang-ratio-readout')).not.toHaveText('Overhang 0.0%', {
    timeout: 10000,
  });

  // Switch camera presets cleanly
  await page.getByTestId('camera-preset-nozzle').click();
  await page.getByTestId('camera-preset-cross-section').click();
  await expect(page.getByText('Z-Clip:')).toBeVisible();
  await page.getByTestId('camera-preset-isometric').click();

  // Jog X axis manually inside Advanced tab
  await page.getByTestId('jog-X-10').click();
  await expect(page.getByText(/XYZ \(120\.0, 110\.0, 15\.0\)/)).toBeVisible();

  // Toggle AI Lab Tutor drawer cleanly
  await page.getByTestId('toggle-ai-drawer').click();
  await expect(page.getByText('Guardrailed AI Lab Assistant')).toBeVisible();

  expect(errors).toEqual([]);
});
