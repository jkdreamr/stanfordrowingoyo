/// <reference types="@cloudflare/vitest-plugin/types" />
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Config, EntryDetail, Settings, User, WeekStats } from '../../shared/types';
import { BREAK_FACTORS, BREAK_GROUP_TARGETS } from '../../shared/breakTraining';
import type { Env } from './index';
import { insertRosterFixture } from './testFixtures';
import { migrateLegacyFixture as migrate } from './migrationFixture';
import { setSetting } from './db/settings';
const bindings = env as unknown as Env;
const NOW = '2026-03-09T18:00:00Z';
type Client = { cookie: string; user: User; rosterId: string };
async function sql<T>(callback: (storage: DurableObjectStorage) => T): Promise<T> {
  return runInDurableObject(
    bindings.TEAM.get(bindings.TEAM.idFromName('stanford')),
    (_instance, state) => callback(state.storage),
  );
}
function api(path: string, client?: Client, method = 'GET', body?: unknown, time = NOW) {
  return SELF.fetch('https://oyo.test/api' + path, {
    method,
    headers: {
      'X-OYO-CSRF': '1',
      'X-OYO-Test-Now': time,
      ...(client ? { Cookie: client.cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function user(name: string, role = 'rower'): Promise<Client> {
  const email = name.toLowerCase() + '@example.com';
  const id = await sql((storage) =>
    insertRosterFixture(storage, name, role, role === 'rower' ? null : email),
  );
  const choices = await (
    await api('/auth/roster', undefined, 'POST', { team_code: 'team-code' })
  ).json<{ id: string }[]>();
  if (role === 'rower') expect(choices.some((row) => row.id === id)).toBe(true);
  const response = await api('/auth/signup', undefined, 'POST', {
    roster_id: id,
    email,
    password: 'password123',
    team_code: 'team-code',
  });
  expect(response.status).toBe(201);
  return {
    cookie: response.headers.get('Set-Cookie')!.split(';')[0],
    user: await response.json<User>(),
    rosterId: id,
  };
}
const workout = {
  date: '2026-03-09',
  modality: 'erg',
  zone: 'E',
  distance_m: 10000,
  title: 'Workout',
  notes: '',
  visibility: 'team',
};
beforeEach(async () => {
  await api('/health');
  await sql((storage) =>
    storage.transactionSync(() => {
      for (const table of [
        'roster',
        'users',
        'sessions',
        'settings',
        'weekly_targets',
        'rate_limits',
        'entries',
        'notifications',
        'audit_log',
      ])
        storage.sql.exec(`DELETE FROM ${table}`);
      migrate(storage);
      setSetting(storage, 'team_code', 'team-code');
    }),
  );
});
const breakWorkout = (activity: string, extra: Record<string, unknown> = {}) => ({
  date: '2026-03-09',
  title: 'Break',
  notes: '',
  activity,
  ...extra,
});
async function post(client: Client, body: unknown) {
  return api('/entries', client, 'POST', body);
}
describe('break training', () => {
  it('defaults to OYO with summer-app break factors and leaves OYO scoring unchanged', async () => {
    const admin = await user('Admin', 'admin');
    const rower = await user('Rower');
    const settings = await (await api('/admin/settings', admin)).json<Settings>();
    expect(settings.training_mode).toBe('oyo');
    expect(settings.break_factors).toEqual(BREAK_FACTORS);
    expect(settings.break_group_targets).toEqual(BREAK_GROUP_TARGETS);
    const entry = await (await post(rower, workout)).json<EntryDetail>();
    expect(entry).toMatchObject({ activity: null, modality: 'erg', zone: 'E', equiv_m: 10000 });
    const bike = await (
      await post(rower, { ...workout, modality: 'bike', zone: 'D', activity: null })
    ).json<EntryDetail>();
    expect(bike).toMatchObject({ activity: null, modality: 'bike', zone: 'D' });
    for (const modality of ['row', 'lift', 'swim', 'other'])
      expect((await post(rower, { ...workout, modality })).status, modality).toBe(400);
  });
  it('scores every activity on its basis and derives the modality', async () => {
    const rower = await user('Rower');
    const cases: [string, Record<string, unknown>, string, number][] = [
      ['erg', { distance_m: 10000 }, 'erg', 10000],
      ['erg_pieces', { distance_m: 10000 }, 'erg', 11000],
      ['row', { distance_m: 12000, duration_s: 3600 }, 'row', 12000],
      ['row_pieces', { distance_m: 10000 }, 'row', 11000],
      ['run', { distance_m: 8000 }, 'run', 10000],
      ['lift_plan', { duration_s: 3600 }, 'lift', 7890],
      ['lift_own', { duration_s: 3600, distance_m: 0 }, 'lift', 5523],
      ['bike_stationary', { duration_s: 3600 }, 'bike', 12624],
      ['bike_outdoor', { duration_s: 3600, distance_m: 30000 }, 'bike', 10257],
      ['swim', { duration_s: 1800 }, 'swim', 7496],
      ['ball_sports', { duration_s: 3600 }, 'other', 5523],
      ['ski_downhill', { duration_s: 3600 }, 'other', 3156],
      ['ski_cross_country', { duration_s: 3600 }, 'other', 12624],
    ];
    let total = 0;
    for (const [activity, extra, modality, meters] of cases) {
      // A client-sent modality or zone never overrides the activity.
      const response = await post(
        rower,
        breakWorkout(activity, { ...extra, modality: 'bike', zone: 'A', preset_id: 'nope' }),
      );
      expect(response.status, activity).toBe(201);
      const entry = await response.json<EntryDetail>();
      expect(entry, activity).toMatchObject({
        activity,
        modality,
        zone: 'E',
        zone_factor: 1,
        equiv_m: meters,
        preset_id: null,
      });
      total += meters;
    }
    const week = await (await api('/stats/week', rower)).json<WeekStats>();
    expect(week.total_m).toBe(total);
    expect(week.by_modality).toEqual({
      erg: 21000,
      row: 23000,
      run: 10000,
      lift: 13413,
      bike: 22881,
      swim: 7496,
      other: 21303,
    });
    expect(Object.values(week.by_zone).every((value) => value === 0)).toBe(true);
    const season = await (await api('/stats/season', rower)).json<WeekStats>();
    expect(season.total_m).toBe(total);
    expect(season.by_modality.lift).toBe(13413);
    expect(Object.values(season.by_zone).every((value) => value === 0)).toBe(true);
  });
  it('rejects invalid break workouts', async () => {
    const rower = await user('Rower');
    for (const body of [
      breakWorkout('yoga', { duration_s: 600 }),
      breakWorkout('lift_plan'),
      breakWorkout('lift_plan', { duration_s: null }),
      breakWorkout('lift_plan', { duration_s: 59 }),
      breakWorkout('lift_plan', { duration_s: 86401 }),
      breakWorkout('lift_plan', { duration_s: 600.5 }),
      breakWorkout('swim', { duration_s: 600, distance_m: -1 }),
      breakWorkout('erg'),
      breakWorkout('erg', { distance_m: 0 }),
      breakWorkout('run', { distance_m: 200001 }),
      breakWorkout('row', { distance_m: 1000.5 }),
      breakWorkout('row', { distance_m: 1000, stroke_rate: 99 }),
    ])
      expect((await post(rower, body)).status, JSON.stringify(body)).toBe(400);
  });
  it('edits between activities and OYO, keeping the logged factor until the work changes', async () => {
    const admin = await user('Admin', 'admin');
    const rower = await user('Rower');
    const settings = await (await api('/admin/settings', admin)).json<Settings>();
    const lift = await (
      await post(rower, breakWorkout('lift_plan', { duration_s: 3600 }))
    ).json<EntryDetail>();
    expect(
      (
        await api('/admin/settings', admin, 'PATCH', {
          break_factors: { ...settings.break_factors, lift_plan: 200, swim: 300 },
        })
      ).status,
    ).toBe(200);
    const patch = async (body: unknown) => {
      const response = await api('/entries/' + lift.id, rower, 'PATCH', body);
      expect(response.status, JSON.stringify(body)).toBe(200);
      return response.json<EntryDetail>();
    };
    expect(await patch({ title: 'Renamed' })).toMatchObject({ title: 'Renamed', equiv_m: 7890 });
    expect(await patch({ duration_s: 1800 })).toMatchObject({ mode_factor: 200, equiv_m: 6000 });
    expect(await patch({ activity: 'swim' })).toMatchObject({
      modality: 'swim',
      mode_factor: 300,
      equiv_m: 9000,
    });
    expect((await api('/entries/' + lift.id, rower, 'PATCH', { activity: 'erg' })).status).toBe(
      400,
    );
    expect(await patch({ activity: 'erg', distance_m: 5000 })).toMatchObject({
      modality: 'erg',
      activity: 'erg',
      equiv_m: 5000,
    });
    expect(await patch({ activity: null, modality: 'bike', zone: 'D' })).toMatchObject({
      activity: null,
      modality: 'bike',
      zone: 'D',
      mode_factor: settings.mode_factors.bike,
      zone_factor: settings.zone_factors.D,
    });
    const oyo = await (await post(rower, workout)).json<EntryDetail>();
    const moved = await api('/entries/' + oyo.id, rower, 'PATCH', {
      activity: 'ball_sports',
      duration_s: 3600,
    });
    expect(await moved.json()).toMatchObject({
      activity: 'ball_sports',
      modality: 'other',
      zone: 'E',
      equiv_m: 5523,
    });
  });
  it('validates settings, switches targets with the mode and resets personal targets', async () => {
    const admin = await user('Admin', 'admin');
    const rower = await user('Rower');
    const settings = await (await api('/admin/settings', admin)).json<Settings>();
    for (const body of [
      { training_mode: 'summer' },
      { break_factors: { erg: 1 } },
      { break_factors: { ...settings.break_factors, lift_plan: 0 } },
      { break_factors: { ...settings.break_factors, lift_plan: 1001 } },
      { break_group_targets: { frosh: 1, normal: 80000, u23: 100000 } },
    ])
      expect(
        (await api('/admin/settings', admin, 'PATCH', body)).status,
        JSON.stringify(body),
      ).toBe(400);
    expect((await api('/admin/settings', rower, 'PATCH', { training_mode: 'break' })).status).toBe(
      403,
    );
    const target = async (path = '/stats/week') =>
      (await (await api(path, rower)).json<{ target_m: number }>()).target_m;
    expect(await target()).toBe(80000);
    expect((await api('/me/target', rower, 'PUT', { target_m: 70000 })).status).toBe(200);
    expect(await target()).toBe(70000);
    // Editing break targets while in OYO changes nothing rowers see.
    await api('/admin/settings', admin, 'PATCH', {
      break_group_targets: { frosh: 110000, normal: 130000, u23: 150000 },
    });
    expect(await target()).toBe(70000);
    expect((await api('/admin/settings', admin, 'PATCH', { training_mode: 'break' })).status).toBe(
      200,
    );
    const config = await (await api('/config', rower)).json<Config>();
    expect(config).toMatchObject({
      training_mode: 'break',
      group_targets: { normal: 130000 },
      break_group_targets: { normal: 130000 },
    });
    expect(config.break_factors).toEqual(BREAK_FACTORS);
    expect(await target()).toBe(130000);
    expect(await target('/stats/week?week=2026-03-02')).toBe(80000);
    expect(await (await api('/me/target', rower)).json()).toMatchObject({
      target_m: 130000,
      source: 'group',
    });
    // OYO targets are remembered and editable while break training is on.
    const during = await (await api('/admin/settings', admin)).json<Settings>();
    expect(during.group_targets.normal).toBe(80000);
    await api('/admin/settings', admin, 'PATCH', {
      group_targets: { frosh: 60000, normal: 85000, u23: 100000 },
    });
    expect(await target()).toBe(130000);
    await api('/admin/settings', admin, 'PATCH', {
      break_group_targets: { frosh: 110000, normal: 140000, u23: 150000 },
    });
    expect(await target()).toBe(140000);
    expect((await api('/me/target', rower, 'PUT', { target_m: 99000 })).status).toBe(200);
    expect(await target()).toBe(99000);
    // Both kinds of workout can be logged in either mode and count toward the same week.
    await post(rower, workout);
    await post(rower, breakWorkout('lift_plan', { duration_s: 3600 }));
    expect((await (await api('/stats/week', rower)).json<WeekStats>()).total_m).toBe(17890);
    expect((await api('/admin/settings', admin, 'PATCH', { training_mode: 'oyo' })).status).toBe(
      200,
    );
    expect(await target()).toBe(85000);
    expect(await (await api('/config', rower)).json()).toMatchObject({
      training_mode: 'oyo',
      group_targets: { normal: 85000 },
    });
    // A later week keeps the mode's targets.
    expect(
      (
        await (
          await api('/stats/week', rower, 'GET', undefined, '2026-03-20T18:00:00Z')
        ).json<{ target_m: number }>()
      ).target_m,
    ).toBe(85000);
  });
  it('recalculates and exports break workouts with their activity', async () => {
    const admin = await user('Admin', 'admin');
    const rower = await user('Rower');
    const settings = await (await api('/admin/settings', admin)).json<Settings>();
    const lift = await (
      await post(rower, breakWorkout('lift_own', { duration_s: 1200 }))
    ).json<EntryDetail>();
    await post(rower, workout);
    await api('/admin/settings', admin, 'PATCH', {
      break_factors: { ...settings.break_factors, lift_own: 100 },
    });
    expect(await (await api('/admin/recalculate', admin, 'POST')).json()).toEqual({ updated: 1 });
    expect(await (await api('/entries/' + lift.id, rower)).json()).toMatchObject({
      mode_factor: 100,
      zone_factor: 1,
      equiv_m: 2000,
    });
    expect(await (await api('/admin/recalculate', admin, 'POST')).json()).toEqual({ updated: 0 });
    const csv = await (await api('/admin/export?start=2026-03-01&end=2026-03-10', admin)).text();
    const [header, ...rows] = csv.trim().split('\r\n');
    expect(header.split(',')).toContain('activity');
    expect(rows.some((row) => row.includes('lift_own'))).toBe(true);
    const leaderboard = await (await api('/leaderboard', rower)).text();
    expect(leaderboard).toContain('12000');
  });
  it('scores and validates zoned rowing entries, preserves snapshots, and clears breakdowns', async () => {
    const admin = await user('Admin', 'admin');
    const rower = await user('Rower');
    const settings = await (await api('/admin/settings', admin)).json<Settings>();
    const response = await post(
      rower,
      breakWorkout('erg', { distance_m: 18000, zone_meters: { E: 6000, D: 12000 } }),
    );
    expect(response.status).toBe(201);
    const entry = await response.json<EntryDetail>();
    expect(entry).toMatchObject({
      zone: 'E',
      zone_meters: { E: 6000, D: 12000 },
      distance_m: 18000,
      mode_factor: 1,
      zone_factor: 1.2333333333333334,
      equiv_m: 22200,
    });
    expect(await (await api('/entries/' + entry.id, rower)).json()).toMatchObject({
      zone_meters: { E: 6000, D: 12000 },
      equiv_m: 22200,
    });
    for (const invalid of [
      breakWorkout('run', {
        distance_m: 18000,
        zone_meters: { E: 6000, D: 12000 },
      }),
      breakWorkout('erg', { distance_m: 17999, zone_meters: { E: 6000, D: 12000 } }),
      breakWorkout('erg', { distance_m: 18000, zone_meters: { E: 6000, T: 12000 } }),
      breakWorkout('erg', { distance_m: 18000, zone_meters: { E: 0, D: 0 } }),
    ])
      expect((await post(rower, invalid)).status, JSON.stringify(invalid)).toBe(400);
    const distanceOnly = await api('/entries/' + entry.id, rower, 'PATCH', {
      distance_m: 17999,
    });
    expect(distanceOnly.status).toBe(400);
    expect(await distanceOnly.json()).toMatchObject({
      error: { message: 'Distance must equal the zone meters.' },
    });
    expect(
      (
        await api('/admin/settings', admin, 'PATCH', {
          zone_factors: { ...settings.zone_factors, D: 1.5 },
        })
      ).status,
    ).toBe(200);
    const unchanged = await (
      await api('/entries/' + entry.id, rower, 'PATCH', {
        distance_m: 18000,
        zone_meters: { E: 6000, D: 12000 },
      })
    ).json<EntryDetail>();
    expect(unchanged).toMatchObject({
      mode_factor: 1,
      zone_factor: 1.2333333333333334,
      equiv_m: 22200,
    });
    const changed = await (
      await api('/entries/' + entry.id, rower, 'PATCH', {
        distance_m: 16000,
        zone_meters: { E: 6000, D: 10000 },
      })
    ).json<EntryDetail>();
    expect(changed).toMatchObject({
      zone_meters: { E: 6000, D: 10000 },
      zone_factor: 1.3125,
      equiv_m: 21000,
    });
    const cleared = await (
      await api('/entries/' + entry.id, rower, 'PATCH', { zone_meters: null })
    ).json<EntryDetail>();
    expect(cleared).toMatchObject({
      zone_meters: null,
      distance_m: 16000,
      zone_factor: 1,
      equiv_m: 16000,
    });
  });
  it('recalculates zoned entries with current factors and exports the breakdown column', async () => {
    const admin = await user('Admin', 'admin');
    const rower = await user('Rower');
    const settings = await (await api('/admin/settings', admin)).json<Settings>();
    const entry = await (
      await post(
        rower,
        breakWorkout('erg', { distance_m: 18000, zone_meters: { E: 6000, D: 12000 } }),
      )
    ).json<EntryDetail>();
    await api('/admin/settings', admin, 'PATCH', {
      zone_factors: { ...settings.zone_factors, D: 1.5 },
    });
    expect(await (await api('/admin/recalculate', admin, 'POST')).json()).toEqual({ updated: 1 });
    expect(await (await api('/entries/' + entry.id, rower)).json()).toMatchObject({
      zone_meters: { E: 6000, D: 12000 },
      mode_factor: 1,
      zone_factor: 1.3333333333333333,
      equiv_m: 24000,
    });
    const csv = await (await api('/admin/export?start=2026-03-01&end=2026-03-10', admin)).text();
    const [header] = csv.trim().split('\r\n');
    expect(header.split(',')).toContain('zone_meters');
    expect(csv).toContain('12000');
  });
});
