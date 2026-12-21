import type { BreakActivity, Entry, Modality, Zone } from '../../../shared/types';
import {
  BREAK_ACTIVITIES,
  BREAK_ACTIVITY_CONFIG,
  BREAK_MIN_SECONDS,
  breakMeters,
  zonedBreakMeters,
} from '../../../shared/breakTraining';
import { IDEMPOTENCY_HEADER } from '../../../shared/headers';
import { addDays, today, weekStart } from '../../../shared/dates';
import { equivalentMeters, ZONES } from '../../../shared/math';
import type { Context } from '../context';
import { refreshUser, requireUser } from '../auth/guards';
import { getSettings } from '../db/settings';
import {
  checkImages,
  deleteEntry,
  details,
  findEntry,
  listEntries,
  saveEntry,
  visibleEntry,
} from '../db/entries';
import { HttpError, json, noContent, readJson } from '../http';
import * as v from '../validate';
import { audit } from '../db/audit';
import { recipients } from '../db/recipients';
function imageIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 4)
    return v.invalid('Select at most four unique images.');
  const ids = value.map((id) => v.string(id, 'Image ID', 1, 200));
  if (new Set(ids).size !== ids.length) return v.invalid('Image IDs must be unique.');
  return ids;
}
const ZONED_BREAK_ACTIVITIES: BreakActivity[] = ['erg', 'erg_pieces', 'row', 'row_pieces'];
function normalizeZoneMeters(value: unknown): Partial<Record<Zone, number>> | null {
  if (value === undefined || value === null) return null;
  const input = v.object(value, 'Zone meters');
  const result: Partial<Record<Zone, number>> = {};
  for (const [key, meters] of Object.entries(input)) {
    const zone = v.enumeration(key, ZONES, 'Zone meter key');
    const amount = v.int(meters, 'Zone meters', 0, 200000);
    if (amount > 0) result[zone] = amount;
  }
  if (!Object.keys(result).length) v.invalid('At least one zone meter must be positive.');
  return result;
}
function sameZoneMeters(
  a: Partial<Record<Zone, number>> | null,
  b: Partial<Record<Zone, number>> | null,
) {
  if (a === null || b === null) return a === b;
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key, index) => key === bKeys[index] && a[key as Zone] === b[key as Zone])
  );
}
function validate(ctx: Context, body: Record<string, unknown>, previous?: Entry): Entry {
  const merged: Record<string, unknown> = { ...previous, ...body };
  const date = v.date(merged.date);
  if (date < '2020-01-01' || date > addDays(today(ctx.now), 1))
    v.invalid('Date must be between 2020-01-01 and tomorrow.');
  const activity =
    merged.activity === undefined
      ? null
      : v.nullable(merged.activity, (value) => v.enumeration(value, BREAK_ACTIVITIES, 'Activity'));
  const zoneMeters = normalizeZoneMeters(merged.zone_meters);
  if (activity) return validateBreak(ctx, merged, previous, date, activity, zoneMeters);
  if (zoneMeters) v.invalid('Zone meters are only allowed for rowing break activities.');
  const modality = v.enumeration<Modality>(merged.modality, ['erg', 'bike', 'run'], 'Modality');
  const zone = v.enumeration(merged.zone, ZONES, 'Zone');
  const distance = v.int(merged.distance_m, 'Distance', 1, 200000);
  const preset =
    merged.preset_id === undefined
      ? null
      : v.nullable(merged.preset_id, (value) => v.string(value, 'Preset', 1, 200));
  if (preset && !ctx.storage.sql.exec('SELECT id FROM presets WHERE id = ?', preset).toArray()[0])
    v.invalid('Preset does not exist.');
  const settings = getSettings(ctx.storage);
  const resnapshot =
    !previous ||
    previous.activity !== null ||
    previous.distance_m !== distance ||
    previous.modality !== modality ||
    previous.zone !== zone;
  const modes = resnapshot
    ? settings.mode_factors
    : { ...settings.mode_factors, [modality]: previous.mode_factor };
  const zones = resnapshot
    ? settings.zone_factors
    : { ...settings.zone_factors, [zone]: previous.zone_factor };
  const optional = (key: string, min: number, max: number, integer = true) =>
    merged[key] === undefined
      ? null
      : v.nullable(merged[key], (value) => v.number(value, key, min, max, integer));
  return {
    id: previous?.id ?? crypto.randomUUID(),
    user_id: previous?.user_id ?? requireUser(ctx).id,
    date,
    week_start: weekStart(date),
    modality,
    zone,
    distance_m: distance,
    activity: null,
    zone_meters: null,
    duration_s: optional('duration_s', 1, 86400),
    avg_split_s: optional('avg_split_s', 60, 600, false),
    stroke_rate: optional('stroke_rate', 10, 60),
    avg_hr: optional('avg_hr', 30, 240),
    title: v.string(merged.title, 'Title', 0, 120, true),
    notes: v.string(merged.notes, 'Notes', 0, 2000),
    preset_id: preset,
    visibility: 'team',
    mode_factor: modes[modality],
    zone_factor: zones[zone],
    equiv_m: equivalentMeters(distance, modality, zone, modes, zones),
    created_at: previous?.created_at ?? ctx.now.toISOString(),
    updated_at: ctx.now.toISOString(),
  };
}
function validateBreak(
  ctx: Context,
  merged: Record<string, unknown>,
  previous: Entry | undefined,
  date: string,
  activity: NonNullable<Entry['activity']>,
  zoneMeters: Partial<Record<Zone, number>> | null,
): Entry {
  const config = BREAK_ACTIVITY_CONFIG[activity];
  if (zoneMeters && !ZONED_BREAK_ACTIVITIES.includes(activity))
    v.invalid('Zone meters are only allowed for rowing break activities.');
  const timed = config.basis === 'minutes';
  const optional = (key: string, min: number, max: number, integer = true) =>
    merged[key] === undefined
      ? null
      : v.nullable(merged[key], (value) => v.number(value, key, min, max, integer));
  const distance = timed
    ? merged.distance_m === undefined || merged.distance_m === null
      ? 0
      : v.int(merged.distance_m, 'Distance', 0, 200000)
    : v.int(merged.distance_m, 'Distance', 1, 200000);
  if (zoneMeters && Object.values(zoneMeters).reduce((sum, meters) => sum + meters, 0) !== distance)
    v.invalid('Distance must equal the zone meters.');
  const duration = timed
    ? v.int(merged.duration_s, 'Duration', BREAK_MIN_SECONDS, 86400)
    : optional('duration_s', 1, 86400);
  const settings = getSettings(ctx.storage);
  const factors = settings.break_factors;
  const amount = timed ? duration : distance;
  const preserveZonedSnapshot =
    !!previous &&
    previous.activity === activity &&
    zoneMeters !== null &&
    sameZoneMeters(previous.zone_meters, zoneMeters);
  const preserveDistanceSnapshot =
    !!previous &&
    previous.activity === activity &&
    zoneMeters === null &&
    previous.zone_meters === null &&
    (timed ? previous.duration_s : previous.distance_m) === amount;
  const factor =
    previous && (preserveZonedSnapshot || preserveDistanceSnapshot)
      ? previous.mode_factor
      : factors[activity];
  const zoneFactor =
    preserveZonedSnapshot && previous
      ? previous.zone_factor
      : zoneMeters
        ? Object.entries(zoneMeters).reduce(
            (sum, [zone, meters]) => sum + meters * settings.zone_factors[zone as Zone],
            0,
          ) / distance
        : 1;
  const equivalent =
    preserveZonedSnapshot && previous
      ? previous.equiv_m
      : zoneMeters
        ? zonedBreakMeters(
            activity,
            zoneMeters,
            { ...factors, [activity]: factor },
            settings.zone_factors,
          )
        : breakMeters(activity, distance, duration, { ...factors, [activity]: factor });
  return {
    id: previous?.id ?? crypto.randomUUID(),
    user_id: previous?.user_id ?? requireUser(ctx).id,
    date,
    week_start: weekStart(date),
    modality: config.modality,
    zone: 'E',
    distance_m: distance,
    activity,
    zone_meters: zoneMeters,
    duration_s: duration,
    avg_split_s: optional('avg_split_s', 60, 600, false),
    stroke_rate: optional('stroke_rate', 10, 60),
    avg_hr: optional('avg_hr', 30, 240),
    title: v.string(merged.title, 'Title', 0, 120, true),
    notes: v.string(merged.notes, 'Notes', 0, 2000),
    preset_id: null,
    visibility: 'team',
    mode_factor: factor,
    zone_factor: zoneFactor,
    equiv_m: equivalent,
    created_at: previous?.created_at ?? ctx.now.toISOString(),
    updated_at: ctx.now.toISOString(),
  };
}
export function get(ctx: Context) {
  const user = requireUser(ctx);
  return json(
    details(ctx.storage, [visibleEntry(ctx.storage, ctx.params.id, user.id)], user.id)[0],
  );
}
export async function create(ctx: Context) {
  const body = await readJson(ctx.request);
  const user = refreshUser(ctx);
  const entry = validate(ctx, body);
  const ids = body.image_ids === undefined ? [] : imageIds(body.image_ids);
  const key = ctx.request.headers.get(IDEMPOTENCY_HEADER);
  if (key !== null && !/^[A-Za-z0-9_-]{8,128}$/.test(key))
    v.invalid('Idempotency-Key must be 8–128 letters, digits, underscores or hyphens.');
  return ctx.storage.transactionSync(() => {
    if (key !== null) {
      const mapping = ctx.storage.sql
        .exec<{ entry_id: string }>(
          'SELECT entry_id FROM entry_idempotency WHERE user_id = ? AND key = ?',
          user.id,
          key,
        )
        .toArray()[0];
      if (mapping) {
        const original = visibleEntry(ctx.storage, mapping.entry_id, user.id);
        return json(details(ctx.storage, [original], user.id)[0]);
      }
    }
    checkImages(ctx.storage, ids, user.id, entry.id);
    saveEntry(
      ctx.storage,
      entry,
      ids,
      false,
      recipients(
        ctx.storage,
        body.tagged_user_ids === undefined ? [] : body.tagged_user_ids,
        entry.user_id,
      ).map((user) => user.id),
      user.id,
    );
    if (key !== null) {
      ctx.storage.sql.exec(
        'DELETE FROM entry_idempotency WHERE created_at < ?',
        new Date(ctx.now.getTime() - 7 * 86400000).toISOString(),
      );
      ctx.storage.sql.exec(
        'INSERT INTO entry_idempotency VALUES (?,?,?,?)',
        user.id,
        key,
        entry.id,
        ctx.now.toISOString(),
      );
    }
    return json(details(ctx.storage, [entry], user.id)[0], 201);
  });
}
function editable(ctx: Context) {
  const user = requireUser(ctx);
  const entry = findEntry(ctx.storage, ctx.params.id);
  if (!entry) throw new HttpError(404, 'NOT_FOUND', 'Entry not found.');
  if (entry.user_id !== user.id && user.role === 'rower') {
    throw new HttpError(403, 'FORBIDDEN', 'Only the owner or staff may change this entry.');
  }
  return entry;
}
export async function patch(ctx: Context) {
  const body = await readJson(ctx.request);
  refreshUser(ctx);
  const previous = editable(ctx);
  const entry = validate(ctx, body, previous);
  const ids = body.image_ids === undefined ? undefined : imageIds(body.image_ids);
  if (ids) checkImages(ctx.storage, ids, entry.user_id, entry.id);
  const tags =
    body.tagged_user_ids === undefined
      ? undefined
      : recipients(ctx.storage, body.tagged_user_ids, entry.user_id).map((user) => user.id);
  ctx.storage.transactionSync(() => {
    saveEntry(ctx.storage, entry, ids, true, tags, requireUser(ctx).id);
    if (entry.user_id !== requireUser(ctx).id)
      audit(ctx, 'entry.update', entry.id, previous, entry);
  });
  return json(details(ctx.storage, [entry], requireUser(ctx).id)[0]);
}
export function remove(ctx: Context) {
  const entry = editable(ctx);
  const user = requireUser(ctx);
  ctx.storage.transactionSync(() => {
    deleteEntry(ctx.storage, entry.id, user.id, ctx.now.toISOString());
    if (entry.user_id !== user.id) audit(ctx, 'entry.delete', entry.id, entry, null);
  });
  return noContent();
}
export function list(ctx: Context) {
  const user = requireUser(ctx);
  const params = new URL(ctx.request.url).searchParams;
  const scope = params.get('scope') ?? 'feed';
  if (!['feed', 'mine'].includes(scope) && !/^user:.+$/.test(scope)) v.invalid('Scope is invalid.');
  let cursor: [string, string] | undefined;
  if (params.has('cursor')) {
    try {
      const encoded = params.get('cursor')!;
      if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error();
      const parts = atob(encoded.replaceAll('-', '+').replaceAll('_', '/')).split('|');
      if (
        parts.length !== 2 ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(parts[0]) ||
        !Number.isFinite(Date.parse(parts[0])) ||
        !/^[0-9a-f-]{36}$/.test(parts[1])
      )
        throw new Error();
      cursor = [parts[0], parts[1]];
    } catch {
      v.invalid('Cursor is invalid.');
    }
  }
  const rows = listEntries(ctx.storage, user.id, scope, cursor);
  const items = rows.slice(0, 20);
  const last = items[items.length - 1];
  return json({
    items: details(ctx.storage, items, user.id),
    next_cursor:
      rows.length > 20
        ? btoa(last.created_at + '|' + last.id)
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replaceAll('=', '')
        : null,
  });
}
