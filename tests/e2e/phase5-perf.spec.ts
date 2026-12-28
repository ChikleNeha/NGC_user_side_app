import { expect, test, type Page } from '@playwright/test';

async function setStoredLanguage(page: Page, language = 'en') {
  await page.addInitScript((value: string) => {
    window.localStorage.setItem('cc.language', value);
  }, language);
}

test('home sphere stays above 30 fps with no long tasks under 4x CPU throttling', async ({
  page,
  context,
}) => {
  test.skip(context.browser()?.browserType().name() !== 'chromium', 'uses CDP throttling');
  await setStoredLanguage(page);
  // No speech synthesis here: the intro goes straight to its blocked state, so the sample
  // measures the living idle sphere with no speech playback events in the background.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-slot="sphere"]')).toBeVisible();

  // Throttle from the start so the sphere's own frame-rate monitor (1.2 s warm-up, then a
  // 1.2 s sample) judges this device at 4x CPU like a low-end phone. If full quality cannot
  // hold 40 fps it steps down to lite; until then it may stay full.
  const client = await context.newCDPSession(page);
  await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const stage = page.locator('[data-slot="sphere-stage"]');
  await page
    .waitForFunction(
      () => {
        const element = document.querySelector('[data-slot="sphere-stage"]');
        return element?.getAttribute('data-quality') !== 'full';
      },
      undefined,
      { timeout: 7000 },
    )
    .catch(() => {
      // Full quality held its frame rate under throttling; measure it as it is.
    });
  // Let the tier change, lazy chunks, fonts, the heading stagger and the intro settle.
  await expect(page.locator('[data-slot="sphere"]')).toBeVisible();
  await page.waitForTimeout(1400);
  const quality = await stage.getAttribute('data-quality');

  const sample = await page.evaluate(
    () =>
      new Promise<{
        frames: number;
        elapsedMs: number;
        longTasks: { duration: number; name: string }[];
      }>((resolve) => {
        const entries: { duration: number; name: string }[] = [];
        const started = performance.now();
        let observer: PerformanceObserver | null = null;
        if ('PerformanceObserver' in window) {
          try {
            observer = new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                entries.push({
                  duration: Math.round(entry.duration),
                  name: `${entry.name}@${Math.round(entry.startTime - started)}`,
                });
              }
            });
            observer.observe({ type: 'longtask', buffered: false });
          } catch {
            observer = null;
          }
        }
        let frames = 0;
        const step = (now: number) => {
          frames += 1;
          if (now - started < 2500) {
            requestAnimationFrame(step);
            return;
          }
          observer?.disconnect();
          resolve({
            frames,
            elapsedMs: now - started,
            longTasks: entries,
          });
        };
        requestAnimationFrame(step);
      }),
  );

  await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const fps = (sample.frames / sample.elapsedMs) * 1000;
  expect(fps, `fps on the ${quality} tier`).toBeGreaterThanOrEqual(30);
  expect(
    sample.longTasks,
    `long tasks on the ${quality} tier (${sample.longTasks.length}): ${JSON.stringify(sample.longTasks)}`,
  ).toEqual([]);
});
