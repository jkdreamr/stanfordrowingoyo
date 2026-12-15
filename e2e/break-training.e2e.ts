import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// page.route cannot rewrite responses fetched by a service worker.
test.use({ serviceWorkers: 'block' });

// The training mode is team-wide and other specs run in parallel against the same team, so these
// tests put one browser in break mode by rewriting its /api/config instead of saving the setting.
// The API accepts break workouts in either mode.
async function breakMode(page: Page) {
  await page.route('**/api/config', async (route) => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({
      response,
      json: { ...config, training_mode: 'break', group_targets: config.break_group_targets },
    });
  });
}
async function openLog(page: Page) {
  await page
    .locator('.shell-sidebar, .shell-tabbar')
    .getByRole('link', { name: 'Log Session', exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole('group', { name: 'Activity', exact: true })).toBeVisible();
}
/** Activity tiles are native radios behind a label; segmented controls are radio buttons. */
async function pick(page: Page, name: string) {
  const radio = page.getByRole('radio', { name, exact: true });
  if ((await radio.evaluate((element) => element.tagName)) === 'BUTTON') await radio.click();
  else await radio.locator('xpath=..').click();
}
async function save(page: Page) {
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/entries' && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  await expect(page.getByRole('heading', { name: 'This Week', exact: true })).toBeVisible();
  return { sent: response.request().postDataJSON(), entry: await response.json() };
}

test('break training logs a timed lift without zones or distance', async ({ makeRower }) => {
  const { page } = await makeRower();
  await breakMode(page);
  await page.reload();
  await openLog(page);
  await expect(page.getByRole('radiogroup', { name: 'Modality' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Zone', exact: true })).toHaveCount(0);
  for (const name of ['Erg', 'Row', 'Lift', 'Run', 'Bike', 'Swim', 'Other'])
    await expect(page.getByRole('radio', { name, exact: true })).toHaveCount(1);
  await pick(page, 'Lift');
  await expect(page.getByRole('textbox', { name: 'Meters', exact: true })).toHaveCount(0);
  await expect(page.getByText('Enter minutes', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Minutes', exact: true }).fill('60');
  await expect(
    page.getByText('60 min × Lift from plan 131.5 = 7,890 E-meters', { exact: true }),
  ).toBeVisible();
  await pick(page, 'Own');
  await expect(
    page.getByText('60 min × Own lift 92.05 = 5,523 E-meters', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill('E2E break lift');
  await page.screenshot({ path: test.info().outputPath('break-lift.png'), fullPage: true });
  const { sent, entry } = await save(page);
  expect(sent).toMatchObject({ activity: 'lift_own', duration_s: 3600, distance_m: 0 });
  expect(entry).toMatchObject({ activity: 'lift_own', modality: 'lift', equiv_m: 5523 });
  const session = page.getByRole('link').filter({ hasText: 'E2E break lift' });
  await expect(session).toBeVisible();
  await expect(session.getByText('5,523', { exact: true })).toBeVisible();
  await expect(session.getByText('60 min')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('break-home.png'), fullPage: true });
  await session.click();
  await expect(page.getByText('Own lift', { exact: true })).toBeVisible();
  await expect(page.getByText('5,523 E-meters', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('break-detail.png'), fullPage: true });
});

test('break training logs distance work, a run in miles, and ball sports', async ({
  makeRower,
}) => {
  const { page, context } = await makeRower();
  await breakMode(page);
  await page.reload();
  await openLog(page);
  await pick(page, 'Row');
  await pick(page, 'With pieces');
  await page.getByRole('textbox', { name: 'Meters', exact: true }).fill('10000');
  await expect(
    page.getByText('10,000 m × Row with pieces 1.1 = 11,000 E-meters', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill('E2E break row');
  expect((await save(page)).entry).toMatchObject({
    activity: 'row_pieces',
    modality: 'row',
    equiv_m: 11000,
  });

  await openLog(page);
  await pick(page, 'Run');
  await pick(page, 'mi');
  await page.getByRole('textbox', { name: 'Miles', exact: true }).fill('5');
  await page.getByLabel('Title', { exact: true }).fill('E2E break run');
  expect((await save(page)).entry).toMatchObject({
    activity: 'run',
    distance_m: 8047,
    equiv_m: 10059,
  });

  await openLog(page);
  await pick(page, 'Other');
  await page.getByRole('textbox', { name: 'Minutes', exact: true }).fill('90');
  await page.getByLabel('Title', { exact: true }).fill('E2E break basketball');
  const ball = (await save(page)).entry;
  expect(ball).toMatchObject({
    activity: 'ball_sports',
    modality: 'other',
    equiv_m: 8285,
  });
  const week = await (await context.request.get('/api/stats/week')).json();
  expect(week.total_m).toBe(29344);
  expect(week.by_modality).toMatchObject({ row: 11000, run: 10059, other: 8285 });

  // Editing reopens the break form on the saved activity.
  await page.goto(`/log?edit=${ball.id}`);
  await expect(page.getByRole('radio', { name: 'Other', exact: true })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Minutes', exact: true })).toHaveValue('90');
});

test('OYO mode keeps the OYO form and still shows earlier break workouts', async ({
  makeRower,
}) => {
  const { page, context } = await makeRower();
  const created = await context.request.post('/api/entries', {
    headers: { 'X-OYO-CSRF': '1' },
    data: {
      date: (await (await context.request.get('/api/config')).json()).today,
      activity: 'swim',
      duration_s: 1800,
      title: 'E2E break swim',
      notes: '',
    },
  });
  expect(created.status()).toBe(201);
  await page.reload();
  const session = page.getByRole('link').filter({ hasText: 'E2E break swim' });
  await expect(session.getByText('7,496', { exact: true })).toBeVisible();
  await page
    .locator('.shell-sidebar, .shell-tabbar')
    .getByRole('link', { name: 'Log Session', exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole('radiogroup', { name: 'Modality' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Activity', exact: true })).toHaveCount(0);
});

test('admin sees break factors and targets and confirms before switching mode', async ({
  adminPage,
}) => {
  await adminPage.goto('/admin/settings');
  await expect(adminPage.getByRole('radio', { name: 'OYO', exact: true })).toBeChecked();
  await expect(adminPage.getByRole('textbox', { name: 'Zone E', exact: true })).toBeVisible();
  await adminPage.getByRole('radio', { name: 'Break Training', exact: true }).click();
  await expect(adminPage.getByRole('textbox', { name: 'Zone E', exact: true })).toHaveCount(0);
  const lift = adminPage.getByRole('textbox', { name: 'Lift from plan', exact: true });
  await expect(lift).toHaveValue('131.5');
  await expect(adminPage.getByRole('textbox', { name: 'Ball sports', exact: true })).toHaveValue(
    '92.05',
  );
  await lift.fill('0');
  await expect(
    adminPage.getByText('Use a factor from 0.01 to 1000.', { exact: true }),
  ).toBeVisible();
  await expect(adminPage.getByRole('button', { name: 'Save Settings' })).toBeDisabled();
  await lift.fill('131.5');
  await adminPage.screenshot({ path: test.info().outputPath('break-admin.png'), fullPage: true });
  await adminPage.getByRole('button', { name: 'Save Settings' }).click();
  const confirm = adminPage.getByRole('dialog', { name: 'Switch to Break Training?', exact: true });
  await expect(confirm).toContainText('personal targets reset');
  // Cancel: saving would change the mode for specs running in parallel.
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirm).not.toBeVisible();
  await adminPage.getByRole('radio', { name: 'OYO', exact: true }).click();
  await expect(adminPage.getByRole('button', { name: 'Save Settings' })).toBeDisabled();
});
