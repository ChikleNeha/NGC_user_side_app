import { expect, test, type Locator, type Page } from '@playwright/test';

async function storeLanguage(page: Page, language = 'en') {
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

function settingsCard(page: Page, heading: string): Locator {
  return page.locator('[data-slot="settings-card"]').filter({
    has: page.getByRole('heading', { level: 2, name: heading }),
  });
}

test.describe('sign in and settings', () => {
  test('signs in, saves every setting in place, requests data and signs out', async ({ page }) => {
    await storeLanguage(page);
    await page.goto('/signin');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Where should we reach you?' }),
    ).toBeVisible();
    await expect(page.getByText('No password needed.')).toBeVisible();
    await expect(page.locator('[data-slot="signin-form"]')).toContainText('+91');
    await expectNoHorizontalScroll(page);

    await page.getByLabel('Mobile number').fill('9876543210');
    await page.getByRole('button', { name: 'Send code' }).click();

    const codeInput = page.getByLabel('Six-digit code');
    await expect(codeInput).toBeVisible();
    await expect(codeInput).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(codeInput).toHaveAttribute('inputmode', 'numeric');
    await expect(page.getByRole('button', { name: /Resend code in/ })).toBeDisabled();
    await expect(page.getByText(/Code expires in/)).toBeVisible();
    // Demo mode says that any six digits work, because the mock accepts any code.
    await expect(page.getByText('Demo mode: any six digits work to sign in.')).toBeVisible();

    // Any six-digit code signs in; this one is deliberately not the old fixed 123456.
    await codeInput.fill('482913');
    await page.getByRole('checkbox', { name: 'Keep me signed in' }).check();
    await page.getByRole('button', { name: 'Verify' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeVisible();

    // No token, phone number or code is kept in browser storage; the session cookie is HttpOnly.
    const storage = await page.evaluate(() => {
      const local: Record<string, string> = {};
      const session: Record<string, string> = {};
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i) as string;
        local[key] = window.localStorage.getItem(key) as string;
      }
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i) as string;
        session[key] = window.sessionStorage.getItem(key) as string;
      }
      return { local, session, cookie: document.cookie };
    });
    const serialized = JSON.stringify(storage);
    expect(serialized).not.toContain('9876543210');
    expect(serialized).not.toContain('123456');
    expect(serialized.toLowerCase()).not.toMatch(/token|bearer|session_id/);
    expect(storage.local['cc.device_id']).toBeTruthy();
    expect(JSON.parse(storage.session['cc.auth.meta'] ?? '{}')).toMatchObject({
      keepSignedIn: true,
    });
    expect(storage.cookie).not.toMatch(/session|token/i);

    // Settings opens from the mobile bottom bar.
    await page.locator('[data-slot="bottom-nav"]').getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    const account = settingsCard(page, 'Account');
    await expect(account).toContainText('+919876543210');
    await expect(account).toContainText('It cannot be changed here.');

    // Devices: seeded second session can be revoked; this device stays.
    const devices = settingsCard(page, 'Signed in devices');
    await expect(devices.getByText('This device', { exact: true })).toBeVisible();
    await expect(devices.getByText('Signed in device', { exact: true })).toBeVisible();
    await expect(devices.getByText('Current', { exact: true })).toBeVisible();
    await devices.getByRole('button', { name: /Revoke/ }).click();
    await expect(devices.getByRole('button', { name: /Revoke/ })).toHaveCount(0);
    await expect(devices.getByText('No other devices are signed in.')).toBeVisible();
    await expect(devices.locator('[data-save-state="saved"]')).toBeVisible();

    // Message privacy saves immediately with a small "Saved".
    const messages = settingsCard(page, 'Messages');
    const privacy = messages.getByRole('switch', {
      name: 'Keep complaint details out of messages',
    });
    await expect(privacy).toHaveAttribute('aria-checked', 'true');
    await privacy.click();
    await expect(privacy).toHaveAttribute('aria-checked', 'false');
    await expect(messages.locator('[data-save-state="saved"]')).toBeVisible();
    await expect(messages.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);

    // Language segmented control changes the whole page and stores the choice.
    const settingsPage = page.locator('[data-slot="settings-page"]');
    const languageGroup = settingsPage.getByRole('group', { name: 'Language' });
    await languageGroup.getByRole('button', { name: 'मराठी' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'सेटिंग्ज' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'mr');
    expect(await page.evaluate(() => window.localStorage.getItem('cc.language'))).toBe('mr');
    await expect(settingsCard(page, 'भाषा').locator('[data-save-state="saved"]')).toBeVisible();
    await settingsPage
      .getByRole('group', { name: 'भाषा' })
      .getByRole('button', { name: 'English' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    // Accessibility settings are stored on the device only.
    const accessibility = settingsCard(page, 'Accessibility');
    await accessibility.getByRole('switch', { name: 'Larger text' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-larger-text', 'true');
    await accessibility.getByRole('switch', { name: 'Switch scanning' }).click();
    await expect(accessibility.getByText('Every 1.7 seconds')).toBeVisible();
    await accessibility.getByRole('switch', { name: 'Switch scanning' }).click();
    await accessibility.getByRole('switch', { name: 'Reduce effects' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-reduce-effects', 'true');
    const accessibilityPrefs = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('cc.accessibility') ?? '{}'),
    );
    expect(accessibilityPrefs).toMatchObject({ largerText: true, reduceEffects: true });
    await accessibility.getByRole('switch', { name: 'Reduce effects' }).click();
    await expectNoHorizontalScroll(page);

    // Data request: choose, confirm, send.
    await page.getByRole('button', { name: 'Start a request' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('What would you like to do?')).toBeVisible();
    await dialog.getByRole('radio', { name: /Deletion/ }).check();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText('Send this request?')).toBeVisible();
    await expect(dialog).toContainText('deletion request');
    await dialog.getByRole('button', { name: 'Send request' }).click();
    await expect(dialog.getByText('Request received')).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toHaveCount(0);

    // The history feature is behind VITE_FEATURE_HISTORY (off until the backend
    // contract is published), so Settings shows no history link.
    await expect(page.getByRole('link', { name: /Conversation history/ })).toHaveCount(0);

    // Sign out calls the server and clears tab session storage.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);

    await page.locator('[data-slot="bottom-nav"]').getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByText('Sign in to see your devices')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Account' })).toHaveCount(0);
  });

  // The demo mock accepts any six-digit code, so it has no wrong-code lockout to exercise.
  // The form's wrong-code, remaining-tries and lockout handling is covered in the
  // integration test tests/integration/auth.test.tsx with explicit server responses.
  test('accepts a different six-digit code than the old fixed one', async ({ page }) => {
    await storeLanguage(page);
    await page.goto('/signin');
    await page.getByLabel('Mobile number').fill('9876543210');
    await page.getByRole('button', { name: 'Send code' }).click();
    const codeInput = page.getByLabel('Six-digit code');

    await codeInput.fill('987654');
    await page.getByRole('button', { name: 'Verify' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeVisible();
  });
});

test.describe('larger text', () => {
  for (const width of [320, 360]) {
    test(`${width}px: text grows about 25% with no horizontal scroll and 48px controls`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 720 });
      await storeLanguage(page);
      await page.goto('/settings');
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

      const bodySizeBefore = await page.evaluate(() =>
        Number.parseFloat(getComputedStyle(document.body).fontSize),
      );
      const cardTitleSizeBefore = await page.evaluate(() => {
        const heading = document.querySelector('[data-slot="settings-card"] h2') as HTMLElement;
        return Number.parseFloat(getComputedStyle(heading).fontSize);
      });

      const accessibility = settingsCard(page, 'Accessibility');
      await accessibility.getByRole('switch', { name: 'Larger text' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-larger-text', 'true');
      await expect(accessibility.locator('[data-save-state="saved"]')).toBeVisible();

      const bodySizeAfter = await page.evaluate(() =>
        Number.parseFloat(getComputedStyle(document.body).fontSize),
      );
      const cardTitleSizeAfter = await page.evaluate(() => {
        const heading = document.querySelector('[data-slot="settings-card"] h2') as HTMLElement;
        return Number.parseFloat(getComputedStyle(heading).fontSize);
      });
      expect(bodySizeAfter / bodySizeBefore).toBeGreaterThanOrEqual(1.24);
      expect(bodySizeAfter / bodySizeBefore).toBeLessThanOrEqual(1.26);
      expect(cardTitleSizeAfter / cardTitleSizeBefore).toBeGreaterThanOrEqual(1.24);

      // Cards stay inside the viewport and rows do not spill sideways.
      const boxes = await page.locator('[data-slot="settings-card"]').evaluateAll((cards) =>
        cards.map((card) => {
          const rect = card.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        }),
      );
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width + 0.5);
      }

      // Touch targets stay at least 48px tall even with larger type.
      for (const control of await page
        .locator('[data-slot="settings-page"] button, [data-slot="settings-page"] a')
        .all()) {
        if (!(await control.isVisible())) continue;
        const box = await control.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(48);
      }

      await expectNoHorizontalScroll(page);

      // The sign-in screen and dialog also hold up at this size.
      await page.goto('/signin');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Where should we reach you?' }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Send code' }).click();
      await expect(page.getByText('10 digits, without +91 or 0')).toBeVisible();
      await expectNoHorizontalScroll(page);
    });
  }
});

test.describe('switch scanning', () => {
  test('completes sign in with only Space/Enter and one moving highlight at 1.7 s', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => {
      window.localStorage.setItem('cc.language', 'en');
      window.localStorage.setItem(
        'cc.accessibility',
        JSON.stringify({
          largerText: false,
          switchScanning: true,
          spokenReplies: false,
          reduceEffects: false,
          scanIntervalMs: 1700,
        }),
      );
    });
    await page.goto('/signin');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Where should we reach you?' }),
    ).toBeVisible();

    // One highlight, and it moves on its own after about 1.7 seconds.
    const active = page.locator('[data-scan-active="true"]');
    await expect(active).toHaveCount(1);
    await expect(page.locator('[data-slot="scan-ring"]')).toBeVisible();
    const firstStop = await active.evaluate((element) => element.outerHTML);
    await expect
      .poll(async () => active.evaluate((element) => element.outerHTML), { timeout: 4000 })
      .not.toBe(firstStop);
    await expect(active).toHaveCount(1);

    const select = async (target: Locator, key: 'Enter' | 'Space' = 'Enter') => {
      await expect(target).toHaveAttribute('data-scan-active', 'true', { timeout: 60_000 });
      await page.keyboard.press(key);
    };

    // Phone field: selecting a text field pauses scanning so the number can be typed.
    const phone = page.getByLabel('Mobile number');
    await select(phone);
    await expect(phone).toBeFocused();
    await page.keyboard.type('9876543210');
    await page.keyboard.press('Escape');
    await expect(phone).not.toBeFocused();

    await select(page.getByRole('button', { name: 'Send code' }), 'Space');
    const codeInput = page.getByLabel('Six-digit code');
    await expect(codeInput).toBeVisible();

    await select(codeInput);
    await expect(codeInput).toBeFocused();
    await page.keyboard.type('123456');
    await page.keyboard.press('Escape');

    // Verify is the last action; Space activates the highlighted button.
    const verify = page.getByRole('button', { name: 'Verify' });
    await select(verify, 'Space');

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.getItem('cc.auth.meta'))).toContain(
      'lastActivity',
    );
  });
});
