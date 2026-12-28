import { expect, test, type Page } from '@playwright/test';

const PROBLEM = 'The water tap in our lane has been dry for three days.';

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

test('a signed-out first message survives sign in, is filed by typing and shows the receipt', async ({
  page,
}) => {
  await storeLanguage(page);
  await page.goto('/');

  await expect(
    page.getByRole('heading', { level: 1, name: 'Tell us what happened' }),
  ).toBeVisible();
  // Browsers with speech recognition show the mic button; others show the placeholder.
  await expect(
    page.locator('[data-slot="mic-button"], [data-slot="sphere-placeholder"]').first(),
  ).toBeVisible();

  const field = page.getByPlaceholder('Type your complaint');
  await expect(field).toBeVisible();
  await field.fill(PROBLEM);
  await page.locator('[data-slot="composer-send"]').click();

  // The message waits in sessionStorage while the sign-in dialog is open.
  expect(await page.evaluate(() => window.sessionStorage.getItem('cc.talk.pending'))).toBe(PROBLEM);
  await expect(page.getByText('Sign in to continue')).toBeVisible();
  await expect(page.getByPlaceholder('Type your complaint')).toHaveValue('');

  await page.getByLabel('Mobile number').fill('9876543210');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Six-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify' }).click();

  await expect(page.getByText('Which taluka and locality is this?')).toBeVisible();
  const userBubble = page.locator('[data-slot="user-message"]');
  await expect(userBubble).toHaveCount(1);
  await expect(userBubble).toContainText(PROBLEM);
  expect(await page.evaluate(() => window.sessionStorage.getItem('cc.talk.pending'))).toBeNull();

  await expect(page.locator('[data-slot="draft-panel"]')).toContainText('What we have so far');
  await expect(page.locator('[data-slot="draft-panel"]')).toContainText(PROBLEM);
  await expect(page.locator('[data-slot="missing-slot"]')).toHaveText([
    'Taluka',
    'Locality or area',
  ]);

  await page.getByRole('button', { name: 'Haveli, Kondhwa' }).click();
  const card = page.locator('[data-slot="confirmation-card"]');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-slot="confirmation-summary"]')).toHaveText(
    `Complaint: ${PROBLEM}\nTaluka: Haveli\nLocality: Kondhwa`,
  );
  await expect(card.getByRole('button', { name: 'Read it to me' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add a photo' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Looks right' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Change something' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await card.getByRole('button', { name: 'Looks right' }).click();

  const receipt = page.locator('[data-slot="receipt"]');
  await expect(
    receipt.getByRole('heading', { level: 2, name: 'Your complaint is filed' }),
  ).toBeVisible();
  await expect(receipt.locator('[data-slot="promise"]')).toHaveCount(3);
  await expect(receipt.locator('[data-slot="promise"]').first()).toContainText('Due ');
  await expect(receipt.getByText('Pending').first()).toBeVisible();
  await expect(receipt.getByRole('link', { name: 'Track this complaint' })).toHaveAttribute(
    'href',
    /^\/c\//,
  );
  await expect(receipt).not.toContainText(/GRV-/);
  await expect(page.locator('body')).not.toContainText(/GRV-/);
  await expect(receipt.getByRole('button', { name: 'Add a photo' })).toHaveCount(0);
  await expect(page.locator('[data-slot="confirmation-card"]')).toHaveCount(0);

  // Nothing about the conversation is kept in browser storage.
  const storage = await page.evaluate(() => ({
    local: { ...window.localStorage },
    session: { ...window.sessionStorage },
  }));
  expect(JSON.stringify(storage)).not.toContain(PROBLEM);
  expect(JSON.stringify(storage)).not.toContain('Which taluka');

  for (const width of [320, 360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalScroll(page);
  }

  await receipt.getByRole('link', { name: 'Track this complaint' }).click();
  await expect(page).toHaveURL(/\/c\//);
  await expect(page.locator('body')).not.toContainText(/GRV-/);
});
