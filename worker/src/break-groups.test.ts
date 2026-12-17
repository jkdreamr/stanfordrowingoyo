/// <reference types="@cloudflare/vitest-plugin/types" />
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BreakGroupChoice, User } from '../../shared/types';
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
  const email = name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com';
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
        'break_groups',
      ])
        storage.sql.exec(`DELETE FROM ${table}`);
      migrate(storage);
      setSetting(storage, 'team_code', 'team-code');
    }),
  );
});
describe('break groups', () => {
  it('defaults from the coaches lists by roster name, then keeps the rower pick', async () => {
    const power = await user('Maxim Ericson');
    expect(await (await api('/me/break-group', power)).json<BreakGroupChoice>()).toEqual({
      group: 'power',
      source: 'roster',
    });
    const response = await api('/me/break-group', power, 'PUT', { group: 'aerobic' });
    expect(response.status).toBe(200);
    expect(await response.json<BreakGroupChoice>()).toEqual({
      group: 'aerobic',
      source: 'chosen',
    });
    expect(await (await api('/me/break-group', power)).json<BreakGroupChoice>()).toEqual({
      group: 'aerobic',
      source: 'chosen',
    });
  });
  it('is unset for names not on the lists and keeps picks per rower', async () => {
    const other = await user('Walk On');
    const balanced = await user('Callen Berwick');
    expect(await (await api('/me/break-group', other)).json<BreakGroupChoice>()).toEqual({
      group: null,
      source: null,
    });
    await api('/me/break-group', other, 'PUT', { group: 'power' });
    expect((await (await api('/me/break-group', balanced)).json<BreakGroupChoice>()).group).toBe(
      'balanced',
    );
  });
  it('rejects unknown groups, signed-out callers and cross-site writes', async () => {
    const rower = await user('Rower');
    expect((await api('/me/break-group', rower, 'PUT', { group: 'u23' })).status).toBe(400);
    expect((await api('/me/break-group', rower, 'PUT', {})).status).toBe(400);
    expect((await api('/me/break-group')).status).toBe(401);
    expect((await api('/me/break-group', undefined, 'PUT', { group: 'power' })).status).toBe(401);
    const noCsrf = await SELF.fetch('https://oyo.test/api/me/break-group', {
      method: 'PUT',
      headers: {
        Cookie: rower.cookie,
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        'X-OYO-Test-Now': NOW,
      },
      body: JSON.stringify({ group: 'power' }),
    });
    expect(noCsrf.status).toBe(403);
    const after = await api('/me/break-group', rower);
    expect(after.status, await after.clone().text()).toBe(200);
    expect((await after.json<BreakGroupChoice>()).group).toBeNull();
  });
  it('is removed with the account', async () => {
    const rower = await user('Rower');
    await api('/me/break-group', rower, 'PUT', { group: 'balanced' });
    await sql((storage) => {
      expect(storage.sql.exec('SELECT * FROM break_groups').toArray()).toHaveLength(1);
    });
    const { removeAccount } = await import('./db/account');
    const { byId } = await import('./db/users');
    await sql((storage) =>
      storage.transactionSync(() => removeAccount(storage, byId(storage, rower.user.id)!)),
    );
    await sql((storage) => {
      expect(storage.sql.exec('SELECT * FROM break_groups').toArray()).toHaveLength(0);
    });
  });
});
