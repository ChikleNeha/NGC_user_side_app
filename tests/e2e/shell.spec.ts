import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: '320', width: 320, height: 720 },
  { name: '360', width: 360, height: 800 },
  { name: '768', width: 768, height: 1024 },
  { name: '1440', width: 1440, height: 900 },
] as const;

const HEADINGS = {
  en: 'Tell us what happened',
  mr: 'काय झाले ते सांगा',
  hi: 'बताइए, क्या हुआ',
} as const;

type Language = keyof typeof HEADINGS;

async function chooseFirstVisitLanguage(page: Page, language: Language) {
  const welcome = page.locator('[data-slot="language-welcome"]');
  await expect(welcome).toBeVisible();
  await welcome.locator(`button[lang="${language}"]`).click();
  await expect(welcome).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS[language] })).toBeVisible();
}

async function storedLanguage(page: Page, language: Language = 'en') {
  await page.addInitScript((value: string) => {
    window.localStorage.setItem('cc.language', value);
  }, language);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.doc, 'documentElement overflows horizontally').toBeLessThanOrEqual(0);
  expect(overflow.body, 'body overflows horizontally').toBeLessThanOrEqual(0);
}

async function loadedFontFamilies(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const families: string[] = [];
    document.fonts.forEach((face) => {
      if (face.status === 'loaded') {
        families.push(face.family.replace(/^["']|["']$/g, ''));
      }
    });
    return families;
  });
}

test.describe('app shell at each target width', () => {
  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}px: shell layout, navigation and English fonts`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/');
      await chooseFirstVisitLanguage(page, 'en');

      const topBar = page.locator('[data-slot="top-bar"]');
      const bottomNav = page.locator('[data-slot="bottom-nav"]');
      const wordmark = topBar.locator('[data-slot="wordmark"]');

      await expect(topBar).toBeVisible();
      await expect(wordmark).toBeVisible();
      await expect(topBar.locator('[data-slot="language-switch"]')).toBeVisible();
      await expect(topBar.locator('[data-slot="language-switch"] button')).toHaveCount(3);
      await expect(page.getByRole('heading', { level: 1, name: HEADINGS.en })).toBeVisible();

      const wordmarkBox = await wordmark.boundingBox();
      const switchBox = await topBar.locator('[data-slot="language-switch"]').boundingBox();
      expect(wordmarkBox && switchBox).toBeTruthy();
      expect(wordmarkBox!.x).toBeGreaterThanOrEqual(0);
      expect(switchBox!.x + switchBox!.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(switchBox!.x).toBeGreaterThanOrEqual(wordmarkBox!.x + wordmarkBox!.width);

      // Language switch buttons are 48 px touch targets.
      for (const button of await topBar.locator('[data-slot="language-switch"] button').all()) {
        const box = await button.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(48);
        expect(box!.width).toBeGreaterThanOrEqual(48);
      }

      const topBarLinks = topBar.getByRole('navigation');
      let visibleNav: ReturnType<Page['locator']>;
      if (viewport.width < 768) {
        await expect(bottomNav).toBeVisible();
        await expect(topBarLinks).toBeHidden();
        await expect(bottomNav.getByRole('link', { name: 'Talk' })).toHaveAttribute(
          'aria-current',
          'page',
        );
        visibleNav = bottomNav;
      } else {
        await expect(bottomNav).toBeHidden();
        await expect(topBarLinks).toBeVisible();
        await expect(topBarLinks.getByRole('link', { name: 'My complaints' })).toBeVisible();
        await expect(topBarLinks.getByRole('link', { name: 'Settings' })).toBeVisible();
        visibleNav = topBarLinks;
      }

      // Every visible nav control is an icon-only 48 px target whose name is in aria-label
      // and appears in a bubble on hover.
      for (const control of await visibleNav.locator('a, button').all()) {
        const box = await control.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(48);
        expect(box!.width).toBeGreaterThanOrEqual(48);
      }
      const complaintsLink = visibleNav.getByRole('link', { name: 'My complaints' });
      const complaintsTip = complaintsLink.locator('[data-slot="nav-tooltip"]');
      await expect(complaintsTip).toBeHidden();
      await complaintsLink.hover();
      await expect(complaintsTip).toBeVisible();
      await expect(complaintsTip).toHaveText('My complaints');

      // Top bar stays one row: 64 px row plus the 1 px hairline (safe area is 0 here).
      const barBox = await topBar.boundingBox();
      expect(barBox!.height).toBeCloseTo(65, 0);

      await expectNoHorizontalScroll(page);

      // English uses Newsreader, and Devanagari is not fetched until it is needed.
      await expect.poll(() => loadedFontFamilies(page)).toContain('Newsreader');
      expect(await loadedFontFamilies(page)).not.toContain('Noto Serif Devanagari');
      const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
      expect(bodyFont).toContain('Newsreader');
      expect(bodyFont).toContain('Noto Serif Devanagari');

      // Navigate through the visible nav for this width.
      await visibleNav.getByRole('link', { name: 'My complaints' }).click();
      await expect(page).toHaveURL(/\/complaints$/);
      await expect(page.getByRole('heading', { level: 1, name: 'My complaints' })).toBeVisible();
      await expect(visibleNav.getByRole('link', { name: 'My complaints' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expectNoHorizontalScroll(page);

      await visibleNav.getByRole('link', { name: 'Settings' }).click();
      await expect(page).toHaveURL(/\/settings$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      await expect(visibleNav.getByRole('link', { name: 'Settings' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expectNoHorizontalScroll(page);

      // Clicking the wordmark returns to Talk.
      await wordmark.click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { level: 1, name: HEADINGS.en })).toBeVisible();
    });
  }
});

test('runs in English, Marathi and Hindi at 320px with the right fonts', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');

  // First visit screen: three large buttons, English pre-highlighted for an en-US browser.
  const welcome = page.locator('[data-slot="language-welcome"]');
  const welcomeButtons = welcome.locator('[data-slot="language-options"] button');
  await expect(welcomeButtons).toHaveCount(3);
  for (const button of await welcomeButtons.all()) {
    const box = await button.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(72);
    expect(box!.width).toBeGreaterThan(250);
  }
  await expect(welcomeButtons.filter({ hasText: 'Suggested' })).toHaveAttribute('lang', 'en');

  await chooseFirstVisitLanguage(page, 'mr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'mr');
  const marathiFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(marathiFont).toContain('Noto Serif Devanagari');
  await expect.poll(() => loadedFontFamilies(page)).toContain('Noto Serif Devanagari');
  await expect(page.getByRole('link', { name: 'माझ्या तक्रारी' }).first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Switch to Hindi from the top bar.
  await page.locator('[data-slot="language-switch"] button[lang="hi"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'बताइए, क्या हुआ' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  await expect(page.locator('[data-slot="language-switch"] button[lang="hi"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('[data-slot="language-switch"] button[lang="mr"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expectNoHorizontalScroll(page);

  // Navigate to every placeholder page in Hindi at 320 px.
  await page.locator('[data-slot="bottom-nav"]').getByRole('link', { name: 'मेरी शिकायतें' }).click();
  await expect(page).toHaveURL(/\/complaints$/);
  await expect(page.getByRole('heading', { level: 1, name: 'मेरी शिकायतें' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.locator('[data-slot="bottom-nav"]').getByRole('link', { name: 'सेटिंग्स' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'सेटिंग्स' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // And back to English.
  await page.locator('[data-slot="language-switch"] button[lang="en"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expectNoHorizontalScroll(page);

  // Reload keeps the stored language and skips the first-visit screen.
  await page.reload();
  await expect(page.locator('[data-slot="language-welcome"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('navbar call icon asks for a person from another page', async ({ page }) => {
  await storedLanguage(page, 'en');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

  await page
    .locator('[data-slot="bottom-nav"]')
    .getByRole('button', { name: 'Talk to a person' })
    .click();
  await expect(page).toHaveURL(/\/$/);
  // Signed out: the hand-off request waits behind sign-in, like any first message.
  await expect(page.getByText('Sign in to continue')).toBeVisible();
});

test('navbar speaker icon toggles spoken replies, on by default, and settings agrees', async ({
  page,
}) => {
  await storedLanguage(page, 'en');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

  const speaker = page
    .locator('[data-slot="bottom-nav"]')
    .getByRole('button', { name: 'Spoken replies' });
  await expect(speaker).toHaveAttribute('aria-pressed', 'true');

  await speaker.click();
  await expect(speaker).toHaveAttribute('aria-pressed', 'false');
  const accessibility = page.locator('[data-slot="settings-card"]').filter({
    has: page.getByRole('heading', { level: 2, name: 'Accessibility' }),
  });
  await expect(accessibility.getByRole('switch', { name: 'Spoken replies' })).not.toBeChecked();

  // The choice survives a reload.
  await page.reload();
  await expect(
    page.locator('[data-slot="bottom-nav"]').getByRole('button', { name: 'Spoken replies' }),
  ).toHaveAttribute('aria-pressed', 'false');
});

test.describe('browser language suggestions', () => {
  test.use({ locale: 'mr-IN' });

  test('pre-highlights Marathi on first visit, stores it, and never asks again', async ({
    page,
  }) => {
    await page.goto('/');
    const welcome = page.locator('[data-slot="language-welcome"]');
    const marathi = welcome.locator('button[lang="mr"]');
    const english = welcome.locator('button[lang="en"]');

    await expect(marathi).toContainText('सुचवलेली');
    await expect(english).not.toContainText('Suggested');
    await expect(marathi).toHaveClass(/border-ink/);

    await marathi.click();
    await expect(page.getByRole('heading', { level: 1, name: 'काय झाले ते सांगा' })).toBeVisible();
    await expect(welcome).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('cc.language'))).toBe('mr');

    await page.reload();
    await expect(page.locator('[data-slot="language-welcome"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'काय झाले ते सांगा' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'mr');
  });
});

test('deep links, 404 and privacy of the reference number', async ({ page }) => {
  await storedLanguage(page, 'en');
  await page.setViewportSize({ width: 360, height: 800 });

  await page.goto('/c/GRV-54321');
  await expect(page.getByRole('heading', { level: 1, name: 'Complaint' })).toBeVisible();
  expect(await page.locator('body').innerText()).not.toContain('GRV-54321');

  await page.goto('/signin');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Where should we reach you?' }),
  ).toBeVisible();

  // The history feature is behind VITE_FEATURE_HISTORY, which is off, so /history 404s.
  await page.goto('/history');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();

  await page.goto('/definitely-not-a-page');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('link', { name: 'Go to Talk', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.en })).toBeVisible();
});

test('keyboard: skip link comes first and focus is visible', async ({ page }) => {
  await storedLanguage(page, 'en');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.en })).toBeVisible();

  await page.keyboard.press('Tab');
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeVisible();

  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});
