import type { BreakGroup, BreakGroupChoice } from '../../../shared/types';
import { rosterBreakGroup } from '../../../shared/breakPlan';

/**
 * A rower's winter break group: their own pick if they made one, otherwise the coaches' list entry
 * for their roster name (or account name when no roster row is linked).
 */
export function getBreakGroup(
  storage: DurableObjectStorage,
  user: { id: string; name: string },
): BreakGroupChoice {
  const chosen = storage.sql
    .exec<{ group_key: BreakGroup }>(
      'SELECT group_key FROM break_groups WHERE user_id = ?',
      user.id,
    )
    .toArray()[0];
  if (chosen) return { group: chosen.group_key, source: 'chosen' };
  const roster = storage.sql
    .exec<{ name: string }>('SELECT name FROM roster WHERE claimed_by_user_id = ?', user.id)
    .toArray()[0];
  const group = rosterBreakGroup(roster?.name) ?? rosterBreakGroup(user.name);
  return group ? { group, source: 'roster' } : { group: null, source: null };
}
export function setBreakGroup(
  storage: DurableObjectStorage,
  user: { id: string; name: string },
  group: BreakGroup,
  now: Date,
): BreakGroupChoice {
  storage.sql.exec(
    'INSERT INTO break_groups VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET group_key=excluded.group_key, updated_at=excluded.updated_at',
    user.id,
    group,
    now.toISOString(),
  );
  return getBreakGroup(storage, user);
}
