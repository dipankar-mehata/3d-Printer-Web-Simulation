import { expect, test } from '@playwright/test';

test('Phase 0: serves COOP/COEP credentialless headers and achieves crossOriginIsolated or Transferable fallback', async ({
  page,
  browserName,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message);
  });

  await page.addInitScript(() => localStorage.setItem('vlab_tutorial_completed', 'true'));
  const response = await page.goto('/');
  expect(response).not.toBeNull();
  const headers = response!.headers();
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(headers['cross-origin-embedder-policy']).toBe('credentialless');

  const isolated = await page.evaluate(() => window.crossOriginIsolated);
  if (browserName === 'chromium' || browserName === 'firefox') {
    expect(isolated).toBe(true);
    const sabAvailable = await page.evaluate(() => typeof SharedArrayBuffer !== 'undefined');
    expect(sabAvailable).toBe(true);
    await expect(page.getByTestId('coi-badge')).toHaveText('SAB');
  } else {
    // WebKit over plain HTTP 127.0.0.1 may gate SAB; verify automatic fallback works cleanly
    await expect(page.getByTestId('coi-badge')).toHaveText(/^(SAB|Transfer)$/);
  }

  await expect(page.getByTestId('renderer-badge')).toHaveText(/webgpu|webgl2/i, { timeout: 15000 });
  expect(consoleErrors).toEqual([]);
});
