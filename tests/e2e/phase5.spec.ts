import { expect, test, type Page } from '@playwright/test';

const STATES = ['idle', 'listening', 'thinking', 'speaking', 'paused', 'error'] as const;

async function setStoredLanguage(page: Page, language = 'en') {
  await page.addInitScript((value: string) => {
    window.localStorage.setItem('cc.language', value);
  }, language);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.doc).toBeLessThanOrEqual(0);
  expect(overflow.body).toBeLessThanOrEqual(0);
}

test('dev-only preview shows all six sphere states and every quality tier', async ({ page }) => {
  await setStoredLanguage(page);
  await page.goto('/dev/sphere');
  await expect(page.getByRole('heading', { level: 1, name: 'Voice sphere preview' })).toBeVisible();

  // Gallery: one card per state, each with a labelled pill and a tiny wave icon.
  const cards = page.locator('[data-slot="preview-card"]');
  await expect(cards).toHaveCount(STATES.length);
  for (const state of STATES) {
    const card = page.locator(`[data-slot="preview-card"][data-state="${state}"]`);
    await expect(card).toHaveCount(1);
    await expect(card.locator('[data-slot="sphere-stage"]')).toHaveAttribute('data-state', state);
    await expect(card.locator('.voice-sphere-pill svg')).toHaveCount(1);
    expect(await card.locator('[data-slot="sphere-stage"]').getAttribute('data-quality')).toBe(
      'full',
    );
  }

  // Interactive sphere: selecting each state changes the state, pill and accessible name.
  for (const state of STATES) {
    await page.locator(`[data-slot="preview-state"][data-value="${state}"]`).click();
    const stage = page.locator('[data-slot="sphere-stage"]').first();
    await expect(stage).toHaveAttribute('data-state', state);
    await expect(stage.locator('[data-slot="sphere"]')).toHaveAttribute('data-state', state);
    const label = (await stage.locator('.voice-sphere-pill__text').textContent())!.trim();
    expect(label.length).toBeGreaterThan(0);
    await expect(stage.locator('[data-slot="sphere"]')).toHaveAttribute('aria-label', label);
    await expect(stage.locator('[role="status"]')).toHaveText(label);
  }

  // Quality tiers are visible on the same preview page.
  for (const quality of ['lite', 'still', 'full'] as const) {
    await page.locator(`[data-slot="preview-quality"][data-value="${quality}"]`).click();
    const stages = page.locator('[data-slot="sphere-stage"]');
    for (let index = 0; index < (await stages.count()); index += 1) {
      await expect(stages.nth(index)).toHaveAttribute('data-quality', quality);
    }
  }

  for (const width of [320, 360, 480, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalScroll(page);
  }
});

test('lite tier hides two layers and three rings on a low-memory device', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 4 });
  });
  await setStoredLanguage(page);
  await page.goto('/');

  const stage = page.locator('[data-slot="sphere-stage"]');
  await expect(stage).toHaveAttribute('data-quality', 'lite');
  const visibility = await stage.evaluate((root) => ({
    lilac: getComputedStyle(root.querySelector('.voice-sphere__layer--lilac')!).display,
    rose: getComputedStyle(root.querySelector('.voice-sphere__layer--rose')!).display,
    sky: getComputedStyle(root.querySelector('.voice-sphere__layer--sky')!).display,
    coral: getComputedStyle(root.querySelector('.voice-sphere__layer--coral')!).display,
    rings: [...root.querySelectorAll('.voice-sphere-rings__ring')].map(
      (ring) => getComputedStyle(ring).display,
    ),
  }));
  // Two layers remain (sky and coral); only the outermost ring shows.
  expect(visibility.sky).not.toBe('none');
  expect(visibility.coral).not.toBe('none');
  expect(visibility.lilac).toBe('none');
  expect(visibility.rose).toBe('none');
  expect(visibility.rings[0]).not.toBe('none');
  expect(visibility.rings.slice(1)).toEqual(['none', 'none', 'none']);
});

test('reduced motion gets the still sphere and no text animation, even on a lite device', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 2 });
  });
  await setStoredLanguage(page);
  await page.goto('/');

  const stage = page.locator('[data-slot="sphere-stage"]');
  await expect(stage).toHaveAttribute('data-quality', 'still');
  const styles = await stage.evaluate((root) => {
    const read = (selector: string) => {
      const element = root.querySelector(selector);
      return element ? getComputedStyle(element) : null;
    };
    return {
      swirl: read('.voice-sphere__swirl')?.animationName,
      layer: read('.voice-sphere__layer--sky')?.animationName,
      ring: read('.voice-sphere-rings__ring')?.animationName,
      pillWave: read('.voice-sphere-pill svg'),
    };
  });
  expect(styles.swirl).toBe('none');
  expect(styles.layer).toBe('none');
  expect(styles.ring).toBe('none');

  // Heading words and transcript helpers render at once with no animation.
  const word = page.locator('.word-rise').first();
  await expect(word).toBeVisible();
  const wordStyle = await word.evaluate((element) => {
    const style = getComputedStyle(element);
    return { animation: style.animationName, opacity: style.opacity };
  });
  expect(wordStyle.animation).toBe('none');
  expect(wordStyle.opacity).toBe('1');
  await expectNoHorizontalScroll(page);
});

test('dev preview route is reachable from the dev server and needs no sign-in', async ({
  page,
}) => {
  await setStoredLanguage(page);
  await page.goto('/dev/sphere');
  await expect(page.getByRole('heading', { level: 1, name: 'Voice sphere preview' })).toBeVisible();
});
