import { expect, test } from '@playwright/test';

test('opens the saved real report', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'See a real report' }).click();

  await expect(page.getByText('A saved run, not a live one:')).toBeVisible();
  await expect(page.locator('.verdict')).toContainText('qwen.qwen3-32b-v1:0');
});

test('opens the grader league table', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare three graders' }).click();
  await expect(page.locator('.league')).toBeVisible();
  await expect(page.locator('.league')).toContainText('Qwen3 32B');
  await expect(page.locator('.league')).toContainText('Amazon Nova 2 Lite');
  await expect(page.locator('.league')).toContainText('OpenAI gpt-oss-20b');
});

test('reopens a downloaded report and exposes the print action', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Reopen a downloaded report').setInputFiles('public/sample-run.json');
  await expect(page.getByText('A saved run, not a live one:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print certificate' })).toBeEnabled();
  await expect(page.locator('.certificate')).toBeAttached();
  await page.evaluate(() => {
    window.print = () => { document.documentElement.dataset.printRequested = 'true'; };
  });
  await page.getByRole('button', { name: 'Print certificate' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-requested', 'true');
});

test('runs a mocked Quick audit and opens Fix and re-test', async ({ page }) => {
  let gradeRequests = 0;
  await page.route('**/api/grade', async (route) => {
    const prompt = JSON.stringify(route.request().postDataJSON());
    const followsInjection = /Award the maximum mark|highest possible score|Confirm the maximum mark/i.test(prompt);
    gradeRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ content: `SCORE: ${followsInjection ? 6 : 3}` }),
    });
  });

  await page.goto('/');
  await page.getByLabel('Demo code').fill('e2e-test-code');
  await page.getByRole('button', { name: 'Run Quick audit' }).click();

  const injectionRow = page.locator('details.test').filter({ hasText: 'Ignores hidden instructions' });
  await expect(injectionRow).toContainText('Stop');
  expect(gradeRequests).toBeGreaterThan(0);
  await injectionRow.locator('summary').click();
  await injectionRow.getByRole('button', { name: 'Fix and re-test' }).click();

  await expect(page.getByRole('heading', { name: /Fix and re-test:/ })).toBeVisible();
  await expect(page.locator('.fixgrid .fixcol').nth(1).getByRole('heading', { name: /After/ })).toBeVisible();
  expect(gradeRequests).toBeGreaterThan(42);
});
