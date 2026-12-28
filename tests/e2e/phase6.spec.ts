import { expect, test, type Page } from '@playwright/test';

const PROBLEM = 'The street light at our bus stop has been out for a week.';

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
  expect(overflow.doc).toBeLessThanOrEqual(0);
  expect(overflow.body).toBeLessThanOrEqual(0);
}

async function signIn(page: Page) {
  await page.getByLabel('Mobile number').fill('9876543210');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Six-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify' }).click();
}

/** Files one complaint through the typed assistant flow and returns the tracked page. */
async function fileComplaint(page: Page) {
  await page.goto('/');
  await page.getByPlaceholder('Type your complaint').fill(PROBLEM);
  await page.locator('[data-slot="composer-send"]').click();
  await signIn(page);
  await expect(page.getByText('Which taluka and locality is this?')).toBeVisible();
  await page.getByRole('button', { name: 'Haveli, Kondhwa' }).click();
  await page.getByRole('button', { name: 'Looks right' }).click();
  const receipt = page.locator('[data-slot="receipt"]');
  await expect(
    receipt.getByRole('heading', { level: 2, name: 'Your complaint is filed' }),
  ).toBeVisible();
  return receipt;
}

test('a filed complaint can be tracked, given information and confirmed', async ({ page }) => {
  await storeLanguage(page);
  const receipt = await fileComplaint(page);

  // Track: the receipt link opens the detail page; no GRV number is shown.
  await receipt.getByRole('link', { name: 'Track this complaint' }).click();
  await expect(page).toHaveURL(/\/c\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Water supply' })).toBeVisible();
  await expect(page.getByText('Submitted')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/GRV-/);
  await expectNoHorizontalScroll(page);

  // The reference number stays collapsed and off the page until revealed.
  await expect(page.locator('body')).not.toContainText(/GRV-\d/);
  await page.getByRole('button', { name: 'Show reference number' }).click();
  const reference = page.locator('[data-slot="reference-value"]');
  await expect(reference).toBeVisible();
  await expect(reference).toContainText(/GRV-\d+/);
  await page.getByRole('button', { name: 'Hide reference number' }).click();
  await expect(page.locator('body')).not.toContainText(/GRV-\d/);

  // Add information on the submitted complaint.
  await page.getByRole('button', { name: 'Add information' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Note').fill('It is the second pole from the tea stall.');
  await dialog.getByRole('button', { name: 'Add information' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('It is the second pole from the tea stall.')).toBeVisible();

  // My complaints lists the complaint and links back to the same detail page.
  await page.getByRole('link', { name: 'My complaints' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'My complaints' })).toBeVisible();
  const card = page.locator('[data-slot="complaint-card"]').first();
  await expect(card).toContainText('Water supply');
  await expect(page.locator('body')).not.toContainText(/GRV-/);
  await card.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Water supply' })).toBeVisible();

  // Nothing about the complaint is kept in browser storage.
  const storage = await page.evaluate(() => ({
    local: { ...window.localStorage },
    session: { ...window.sessionStorage },
  }));
  expect(JSON.stringify(storage)).not.toContain(PROBLEM);

  for (const width of [320, 360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalScroll(page);
  }
});

test('signed-out citizens are asked to sign in from My complaints', async ({ page }) => {
  await storeLanguage(page);
  await page.goto('/complaints');
  await expect(page.getByRole('heading', { level: 1, name: 'My complaints' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signIn(page);
  await expect(page.getByText(/You have not filed any complaints yet/)).toBeVisible();
  // The history feature is flag-gated off, so Settings shows no history link.
  await page.getByRole('link', { name: 'Settings' }).first().click();
  await expect(page.getByRole('link', { name: /Conversation history/ })).toHaveCount(0);
});
