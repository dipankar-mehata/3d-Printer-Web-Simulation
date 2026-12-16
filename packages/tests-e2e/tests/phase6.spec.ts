import { expect, test } from '@playwright/test';

test('Phase 6: Guided Lab Evaluator, SHA-256 OPFS/Cache integrity modal, adaptive LOD & JSON export', async ({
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

  // Verify Adaptive Bead LOD toggle cycles cleanly
  await expect(page.getByTestId('lod-toggle-btn')).toHaveText('LOD:Auto');
  await page.getByTestId('lod-toggle-btn').click();
  await expect(page.getByTestId('lod-toggle-btn')).toHaveText('LOD:4g');
  await page.getByTestId('lod-toggle-btn').click();
  await expect(page.getByTestId('lod-toggle-btn')).toHaveText('LOD:8g');
  await page.getByTestId('lod-toggle-btn').click();

  // Verify OPFS & Cache API Storage Modal via Export menu + SHA-256 integrity hashing
  await page.getByTestId('export-menu-btn').click();
  await page.getByTestId('open-storage-btn').click();
  await page.getByTestId('verify-sha256-btn').click();
  await expect(page.getByText(/SHA-256 Asset Integrity/i)).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('/kb/kb-index.orama.json')).toBeVisible();
  await page.keyboard.press('Escape');

  // Open Telemetry drawer to inspect Guided Lab 4 checklist reaching 3/3 PASS via reactive slicing
  await page.getByTestId('toggle-right-drawer').click();
  await page.getByTestId('lab-selector').selectOption('lab-4-overhang-trees');
  await expect(page.getByTestId('lab-pass-badge')).toContainText('1/3');
  await page.getByTestId('tree-supports-toggle').click();
  await expect(page.getByTestId('lab-pass-badge')).toContainText('3/3 PASS', { timeout: 20000 });

  // Verify baseline JS heap footprint remains < 250 MB when WebLLM is not loaded
  const heapMb = await page.evaluate(() => {
    const perf = performance as unknown as { memory?: { usedJSHeapSize: number } };
    return perf.memory ? perf.memory.usedJSHeapSize / (1024 * 1024) : 0;
  });
  expect(heapMb).toBeLessThan(250);

  // Verify .json diagnostic export triggers download cleanly via Export menu
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-menu-btn').click();
  await page.getByTestId('export-json-btn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('lab-diagnostic-report-lab-4-overhang-trees.json');

  expect(errors).toEqual([]);
});
