import { expect, test } from '@playwright/test';

test('Phase 4: Reactive Rust/WASM slicer + live organic tree supports on overhanging STL', async ({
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

  // Switch to Lab 4 (Overhang Bridge & Angle Test) and enable Organic Tree Supports
  await page.getByTestId('lab-selector').selectOption('lab-4-overhang-trees');
  await expect(page.getByTestId('sample-model-selector')).toHaveValue('overhang-test');
  await page.getByTestId('tree-supports-toggle').click();

  // Reactive slicer automatically updates toolpaths without clicking a separate Slice button
  await expect(page.getByText(/Layer 0 \/ [1-9]/)).toBeVisible({ timeout: 20000 });
  await page.getByTestId('speed-100x').click();
  await page.getByTestId('sim-play-btn').click();

  await expect(page.getByTestId('lifecycle-label')).not.toHaveText('Idle', { timeout: 15000 });

  expect(errors).toEqual([]);
});
