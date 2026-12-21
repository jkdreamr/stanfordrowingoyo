import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// page.route cannot rewrite responses fetched by a service worker.
test.use({ serviceWorkers: 'block' });

// Training mode is team-wide and specs run in parallel, so this browser alone sees break mode.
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

test('a rower picks a break group and logs the day’s workout in two taps', async ({
  makeRower,
}) => {
  const { page, context } = await makeRower();
  // Thursday Dec 17 2026, 10am in Stanford.
  await context.setExtraHTTPHeaders({ 'X-OYO-Test-Now': '2026-12-17T18:00:00Z' });
  await breakMode(page);
  await page.goto('/');

  // Synthetic rowers are not on the coaches' lists, so the card asks for a group.
  const card = page.locator('.break-today');
  await expect(card.getByRole('heading', { name: 'Today’s Workout' })).toBeVisible();
  await card.getByRole('button', { name: 'Power', exact: true }).click();
  await expect(card.getByText('E - 18k C2 Erg', { exact: true })).toBeVisible();
  await expect(card.getByText('18,000 m', { exact: true })).toBeVisible();
  await expect(card.getByText(/3 x 6k - 18-20spm/)).toBeVisible();
  // Break training starts today; the Mon/Tue team practices are not missed workouts.
  await expect(card.getByRole('region', { name: 'Not Logged Yet' })).toHaveCount(0);
  await expect(card.getByRole('link', { name: 'Power Group, change group' })).toBeVisible();

  await card.getByRole('link', { name: 'I Did It' }).click();
  await expect(page.getByText('Power plan · Thu, Dec 17', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'E Meters', exact: true })).toHaveValue('18000');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(
    'Power plan · E - 18k C2 Erg',
  );
  const today = await save(page);
  expect(today.sent).toMatchObject({
    activity: 'erg',
    distance_m: 18000,
    date: '2026-12-17',
    title: 'Power plan · E - 18k C2 Erg',
  });
  expect(today.sent.notes).toBe('');
  expect(today.entry).toMatchObject({ modality: 'erg', equiv_m: 18000 });
  await expect(card.getByRole('link', { name: /Logged/ })).toBeVisible();
  await expect(card.getByRole('link', { name: 'I Did It' })).toHaveCount(0);

  // The group link on Home opens the Break Plan tab, which leads Plan in break mode,
  // shows what is logged and changes the group.
  await card.getByRole('link', { name: 'Power Group, change group' }).click();
  await expect(page).toHaveURL(/\/plan\?tab=break$/);
  // The Break Plan tab leads Plan in break mode, shows what is logged and changes the group.
  await expect(page.getByRole('tab', { name: 'Break Plan', selected: true })).toBeVisible();
  await page.goto('/plan');
  await expect(page.getByRole('tab', { name: 'Break Plan', selected: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Power', checked: true })).toBeVisible();
  const thursday = page.locator('article[aria-current="date"]');
  await expect(thursday.getByText('Today · Thu, Dec 17')).toBeVisible();
  await expect(thursday.getByRole('link', { name: 'Logged' })).toBeVisible();
  await page.getByRole('radio', { name: 'Balanced', exact: true }).click();
  await expect(page.getByText('You picked this group.')).toBeVisible();
  await expect(thursday.getByText('E - 15k C2 or Row', { exact: true })).toBeVisible();
  await expect(thursday.getByRole('link', { name: 'I Did It' })).toBeVisible();
});

test('an aerobic E/D plan logs and edits its zone meters', async ({ makeRower }) => {
  const { page, context } = await makeRower();
  await context.setExtraHTTPHeaders({ 'X-OYO-Test-Now': '2026-12-18T18:00:00Z' });
  await breakMode(page);
  await expect(
    await context.request.put('/api/me/break-group', {
      data: { group: 'aerobic' },
      headers: { 'X-OYO-CSRF': '1' },
    }),
  ).toBeOK();
  await page.goto('/');
  const card = page.locator('.break-today');
  await expect(card.getByText('E/D - 18k C2 Erg', { exact: true })).toBeVisible();
  await card.getByRole('link', { name: 'I Did It' }).click();
  await expect(page.getByRole('textbox', { name: 'E Meters', exact: true })).toHaveValue('6000');
  await expect(page.getByRole('textbox', { name: 'D Meters', exact: true })).toHaveValue('12000');
  await expect(page.getByRole('textbox', { name: 'C Meters', exact: true })).toBeVisible();
  await expect(page.getByText('Total: 18,000 m', { exact: true })).toBeVisible();
  await expect(page.getByText('22,200 E-meters', { exact: false }).first()).toBeVisible();
  const logged = await save(page);
  expect(logged.sent).toMatchObject({
    activity: 'erg',
    distance_m: 18000,
    zone_meters: { E: 6000, D: 12000 },
    date: '2026-12-18',
  });
  expect(logged.entry).toMatchObject({
    zone_meters: { E: 6000, D: 12000 },
    equiv_m: 22200,
  });
  await page.goto(`/entries/${logged.entry.id}`);
  await expect(page.getByText('E 6k · D 12k', { exact: true })).toBeVisible();

  await page.goto(`/log?edit=${logged.entry.id}`);
  const dMeters = page.getByRole('textbox', { name: 'D Meters', exact: true });
  await expect(dMeters).toHaveValue('12000');
  await dMeters.fill('0');
  await expect(page.getByText('Total: 6,000 m', { exact: true })).toBeVisible();
  await expect(page.getByText('6,000 E-meters', { exact: false }).first()).toBeVisible();
  const zeroed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/entries/${logged.entry.id}` &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const zeroedResponse = await zeroed;
  expect(zeroedResponse.status()).toBe(200);
  expect(zeroedResponse.request().postDataJSON()).toMatchObject({
    distance_m: 6000,
    zone_meters: { E: 6000 },
  });
  expect(await zeroedResponse.json()).toMatchObject({
    zone_meters: { E: 6000 },
    equiv_m: 6000,
  });

  await page.goto(`/log?edit=${logged.entry.id}`);
  const restoredDMeters = page.getByRole('textbox', { name: 'D Meters', exact: true });
  await expect(restoredDMeters).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'C Meters', exact: true })).toBeVisible();
  await restoredDMeters.fill('10000');
  await expect(page.getByText('19,500 E-meters', { exact: false }).first()).toBeVisible();
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/entries/${logged.entry.id}` &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  const updated = await response.json();
  expect(response.request().postDataJSON()).toMatchObject({
    distance_m: 16000,
    zone_meters: { E: 6000, D: 10000 },
  });
  expect(updated).toMatchObject({
    zone_meters: { E: 6000, D: 10000 },
    equiv_m: 19500,
  });
  await page.goto(`/entries/${logged.entry.id}`);
  await expect(page.getByText('E 6k · D 10k', { exact: true })).toBeVisible();
});

test('outside break mode Home keeps Today’s Plan and Plan has no Break Plan tab', async ({
  makeRower,
}) => {
  const { page, context } = await makeRower();
  await context.setExtraHTTPHeaders({ 'X-OYO-Test-Now': '2026-12-17T18:00:00Z' });
  await page.route('**/api/config', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), training_mode: 'oyo' } });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Today’s Workout' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: "Today's Plan" })).toBeVisible();
  await page.goto('/plan?tab=break');
  await expect(page.getByRole('tab', { name: 'Schedule', selected: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Break Plan' })).toHaveCount(0);
});

test('workouts logged by hand keep days off the catch-up list and warn before a second log', async ({
  makeRower,
}) => {
  const { page, context } = await makeRower();
  // Saturday Dec 19 2026, 10am in Stanford.
  await context.setExtraHTTPHeaders({ 'X-OYO-Test-Now': '2026-12-19T18:00:00Z' });
  await breakMode(page);
  await expect(
    await context.request.put('/api/me/break-group', {
      data: { group: 'balanced' },
      headers: { 'X-OYO-CSRF': '1' },
    }),
  ).toBeOK();
  for (const [date, activity, distance_m] of [
    ['2026-12-14', 'row', 16000],
    ['2026-12-17', 'row', 15000],
    ['2026-12-19', 'erg', 12000],
  ] as const)
    await expect(
      await context.request.post('/api/entries', {
        data: { date, activity, distance_m, title: 'By hand', notes: '', visibility: 'team' },
        headers: { 'X-OYO-CSRF': '1' },
      }),
    ).toBeOK();
  await page.goto('/');
  const card = page.locator('.break-today');
  await expect(card.getByText('5 x 2000m C2 Erg + 10k E', { exact: true })).toBeVisible();
  await expect(card.getByText(/already logged 12,000 m of rowing today/)).toBeVisible();
  await expect(card.getByRole('link', { name: 'I Did It' })).toBeVisible();
  // Thursday was rowed by hand and Mon/Tue were team practice, so only Friday is missing.
  const missed = card.getByRole('region', { name: 'Not Logged Yet' });
  await expect(missed.getByRole('link')).toHaveCount(1);
  await missed.getByRole('link', { name: /E\/D - 18k C2 Erg/ }).click();
  await expect(page.getByText('Balanced plan · Fri, Dec 18', { exact: true })).toBeVisible();
  const friday = await save(page);
  expect(friday.sent).toMatchObject({ activity: 'erg', distance_m: 18000, date: '2026-12-18' });
  await expect(card.getByRole('region', { name: 'Not Logged Yet' })).toHaveCount(0);
});
