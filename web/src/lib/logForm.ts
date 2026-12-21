import { addDays } from '../../../shared/dates';
import { equivalentMeters, ZONES } from '../../../shared/math';
import {
  BREAK_ACTIVITIES,
  BREAK_ACTIVITY_CONFIG,
  breakMeters,
  zonedBreakMeters,
} from '../../../shared/breakTraining';
import type {
  BreakActivity,
  Config,
  EntryModality,
  EntryDetail,
  EntryInput,
  Modality,
  Preset,
  Zone,
} from '../../../shared/types';
import {
  formatDuration,
  formatEMeters,
  formatFactor,
  formatKm,
  formatMeters,
  formatNumber,
  formatSplit,
  parseDuration,
  parseSplit,
  splitFromTime,
} from './format';
export const METERS_PER_MILE = 1609.344;
export type LogDraft = {
  modality: Modality;
  zone: Zone;
  /** Set while logging break training; null for OYO sessions. */
  activity: BreakActivity | null;
  /** Per-zone meters for a planned rowing session. */
  zones: Partial<Record<Zone, string>> | null;
  /** Work for break activities scored on minutes. */
  minutes: string;
  distance: string;
  unit: 'm' | 'km' | 'mi';
  date: string;
  duration: string;
  split: string;
  rate: string;
  hr: string;
  title: string;
  notes: string;
  preset: string | null;
};
/** The seven choices on the break training form, each with the activities it can be logged as. */
export const BREAK_CATEGORIES: { modality: EntryModality; activities: BreakActivity[] }[] = (
  ['erg', 'row', 'lift', 'run', 'bike', 'swim', 'other'] as EntryModality[]
).map((modality) => ({
  modality,
  activities: BREAK_ACTIVITIES.filter(
    (activity) => BREAK_ACTIVITY_CONFIG[activity].modality === modality,
  ),
}));
export function isTimedActivity(activity: BreakActivity | null) {
  return !!activity && BREAK_ACTIVITY_CONFIG[activity].basis === 'minutes';
}
/** Split and stroke rate only describe erg and water sessions. */
export function isRowing(draft: Pick<LogDraft, 'activity' | 'modality'>) {
  const modality = draft.activity ? BREAK_ACTIVITY_CONFIG[draft.activity].modality : draft.modality;
  return modality === 'erg' || modality === 'row';
}
export function activeZones(draft: LogDraft): LogDraft['zones'] {
  return draft.activity && isRowing(draft) && !isTimedActivity(draft.activity) ? draft.zones : null;
}
const oyoModality = (value: EntryModality | undefined): Modality | undefined =>
  value === 'erg' || value === 'bike' || value === 'run' ? value : undefined;
/** The break activity that stands in for an OYO preset, plan session or draft. */
export function breakActivityFor(modality: Modality): BreakActivity {
  return modality === 'bike' ? 'bike_stationary' : modality;
}
export function logDraft(
  today: string,
  entry?: EntryDetail,
  preset?: Preset,
  mode: Config['training_mode'] = 'oyo',
): LogDraft {
  const activity = entry
    ? entry.activity
    : mode === 'break'
      ? breakActivityFor(preset?.modality ?? 'erg')
      : null;
  const timed = isTimedActivity(activity);
  const zones = entry?.zone_meters
    ? (Object.fromEntries(
        Object.entries(entry.zone_meters).map(([zone, meters]) => [zone, String(meters)]),
      ) as Partial<Record<Zone, string>>)
    : null;
  return {
    modality: oyoModality(entry?.modality) ?? preset?.modality ?? 'erg',
    zone: entry?.zone ?? preset?.zone ?? 'E',
    activity,
    zones,
    minutes: timed && entry?.duration_s ? String(Math.round(entry.duration_s / 60)) : '',
    distance: zones
      ? String(zoneTotalMeters(zones))
      : String(
          (timed && !entry?.distance_m ? null : entry?.distance_m) ?? preset?.distance_m ?? '',
        ),
    unit: 'm',
    date: entry?.date ?? today,
    duration: !timed && entry?.duration_s ? formatDuration(entry.duration_s) : '',
    split: entry?.avg_split_s ? formatSplit(entry.avg_split_s) : '',
    rate: entry?.stroke_rate ? String(entry.stroke_rate) : '',
    hr: entry?.avg_hr ? String(entry.avg_hr) : '',
    title: entry?.title ?? preset?.name ?? '',
    notes: entry?.notes ?? '',
    preset: entry?.preset_id ?? preset?.id ?? null,
  };
}
/**
 * A draft saved on this device may predate break training or the team's current mode. Fill what it
 * lacks and move a new session onto the form the team is using now.
 */
export function currentDraft(
  stored: LogDraft,
  initial: LogDraft,
  mode: Config['training_mode'],
  editing: boolean,
): LogDraft {
  const draft = {
    ...initial,
    ...stored,
    zones: stored.zones ?? null,
    activity: BREAK_ACTIVITIES.includes(stored.activity as BreakActivity) ? stored.activity : null,
  };
  if (!editing && mode === 'break' && !draft.activity)
    // Work already typed keeps its modality; an empty draft follows the shortcut that opened it.
    draft.activity = stored.distance
      ? breakActivityFor(draft.modality)
      : (initial.activity ?? 'erg');
  if (!editing && mode === 'oyo' && draft.activity) {
    draft.modality = oyoModality(BREAK_ACTIVITY_CONFIG[draft.activity].modality) ?? draft.modality;
    draft.activity = null;
    draft.zones = null;
  }
  if (!draft.activity || !isRowing(draft)) draft.zones = null;
  if (draft.zones !== null)
    return { ...draft, unit: 'm', distance: String(zoneTotalMeters(draft.zones)) };
  if (draft.unit === 'mi' && draft.activity !== 'run')
    return { ...draft, unit: 'm', distance: draft.distance ? String(distanceMeters(draft)) : '' };
  return draft;
}
/** Switch break activity, keeping what was typed where it still applies. */
export function withActivity(draft: LogDraft, activity: BreakActivity): LogDraft {
  const zones = activeZones({ ...draft, activity });
  const miles = draft.unit === 'mi' && activity !== 'run' && zones === null;
  return {
    ...draft,
    activity,
    unit: miles ? 'm' : draft.unit,
    distance: miles && draft.distance ? String(distanceMeters(draft)) : draft.distance,
  };
}
export function distanceMeters(draft: Pick<LogDraft, 'distance' | 'unit'>) {
  const value = Number(draft.distance);
  return draft.unit === 'mi'
    ? Math.round(value * METERS_PER_MILE)
    : value * (draft.unit === 'km' ? 1000 : 1);
}
/** Distance as typed in another unit, without float noise. */
export function convertDistance(
  draft: Pick<LogDraft, 'distance' | 'unit'>,
  unit: LogDraft['unit'],
) {
  if (!draft.distance) return '';
  const meters = distanceMeters(draft);
  return String(
    unit === 'mi'
      ? // Four decimals is under a fifth of a meter, so converting back gives the same meters.
        Math.round((meters / METERS_PER_MILE) * 10000) / 10000
      : unit === 'km'
        ? meters / 1000
        : meters,
  );
}
function numericZoneMeters(zones: LogDraft['zones']): Partial<Record<Zone, number>> {
  const result: Partial<Record<Zone, number>> = {};
  if (!zones) return result;
  for (const [zone, raw] of Object.entries(zones)) {
    const meters = Number(raw);
    if (ZONES.includes(zone as Zone) && Number.isInteger(meters) && meters > 0 && meters <= 200000)
      result[zone as Zone] = meters;
  }
  return result;
}
function zoneTotalMeters(zones: LogDraft['zones']) {
  return Object.values(numericZoneMeters(zones)).reduce((sum, meters) => sum + meters, 0);
}
function breakWork(draft: LogDraft) {
  const timed = isTimedActivity(draft.activity);
  const zones = activeZones(draft);
  const distance = timed ? 0 : zones !== null ? zoneTotalMeters(zones) : distanceMeters(draft);
  const duration = timed
    ? draft.minutes
      ? Number(draft.minutes) * 60
      : null
    : draft.duration
      ? parseDuration(draft.duration)
      : null;
  return { timed, distance, duration };
}
function breakReceipt(draft: LogDraft, activity: BreakActivity, config: Config) {
  const { timed, distance, duration } = breakWork(draft);
  const factor = config.break_factors[activity];
  const amount = timed ? (duration ?? 0) / 60 : distance;
  const zones = activeZones(draft);
  const zoneMeters = numericZoneMeters(zones);
  const zoned = zones !== null;
  const equivalent = zoned
    ? zonedBreakMeters(activity, zoneMeters, config.break_factors, config.zone_factors)
    : breakMeters(activity, distance, duration, config.break_factors);
  const rawEquivalent = zoned
    ? Object.entries(zoneMeters).reduce(
        (sum, [zone, meters]) => sum + meters * config.zone_factors[zone as Zone],
        0,
      ) * factor
    : amount * factor;
  const rounded = Math.abs(rawEquivalent - equivalent) > 1e-6;
  if (zoned) {
    const breakdown = Object.entries(zoneMeters)
      .map(
        ([zone, meters]) =>
          `${zone} ${formatNumber(meters)} m × ${formatFactor(config.zone_factors[zone as Zone])}`,
      )
      .join(' + ');
    return `${breakdown} × ${BREAK_ACTIVITY_CONFIG[activity].label} ${formatFactor(factor)} ${rounded ? '≈' : '='} ${formatEMeters(equivalent)}`;
  }
  return `${formatNumber(amount)} ${timed ? 'min' : 'm'} × ${BREAK_ACTIVITY_CONFIG[activity].label} ${formatFactor(factor)} ${rounded ? '≈' : '='} ${formatEMeters(equivalent)}`;
}
export function logReceipt(draft: LogDraft, config: Config) {
  if (draft.activity) return breakReceipt(draft, draft.activity, config);
  const distance = distanceMeters(draft);
  const mode = config.mode_factors[draft.modality];
  const zone = config.zone_factors[draft.zone];
  const raw = distance * mode * zone;
  const equivalent = equivalentMeters(
    distance,
    draft.modality,
    draft.zone,
    config.mode_factors,
    config.zone_factors,
  );
  const rounded = Math.abs(raw - equivalent) > Number.EPSILON * Math.max(1, Math.abs(raw)) * 4;
  const modality = draft.modality === 'erg' ? 'Erg' : draft.modality === 'bike' ? 'Bike' : 'Run';
  return `${formatNumber(distance)} m × ${modality} ${formatFactor(mode)} × Zone ${draft.zone} ${formatFactor(zone)} ${rounded ? '≈' : '='} ${formatEMeters(equivalent)}`;
}
export function suggestedTitle(draft: LogDraft) {
  if (draft.activity) {
    const label = BREAK_ACTIVITY_CONFIG[draft.activity].label;
    if (isTimedActivity(draft.activity)) {
      const minutes = Number(draft.minutes);
      return draft.minutes && Number.isFinite(minutes) && minutes > 0
        ? `${formatNumber(minutes)} min ${label}`
        : label;
    }
    const zones = activeZones(draft);
    const meters = zones !== null ? zoneTotalMeters(zones) : distanceMeters(draft);
    if (!Number.isFinite(meters) || meters <= 0) return label;
    const distanceLabel =
      zones !== null
        ? formatMeters(meters)
        : draft.unit === 'mi'
          ? `${draft.distance} mi`
          : draft.unit === 'km'
            ? formatKm(meters)
            : formatMeters(meters);
    return `${distanceLabel} ${label}`;
  }
  const meters = distanceMeters(draft);
  if (!Number.isFinite(meters) || meters <= 0) return 'e.g. 3x6k E';
  return `${draft.unit === 'km' ? formatKm(meters) : formatMeters(meters)} ${draft.zone} ${draft.modality === 'erg' ? 'Erg' : draft.modality === 'bike' ? 'Bike' : 'Run'}`;
}
export function logValues(
  draft: LogDraft,
  config: Config,
  photos: readonly { key: string; id?: string; file?: File }[] = [],
) {
  const activity = draft.activity;
  const zones = activeZones(draft);
  const work = activity
    ? breakWork(draft)
    : {
        timed: false,
        distance: zones !== null ? zoneTotalMeters(zones) : distanceMeters(draft),
        duration: draft.duration ? parseDuration(draft.duration) : null,
      };
  const { timed, distance, duration } = work;
  const rowing = isRowing(draft);
  const zoneMeters = numericZoneMeters(zones);
  const derivedSplit =
    (activity ? rowing : draft.modality === 'erg') && duration !== null && distance > 0
      ? splitFromTime(duration, distance)
      : null;
  const errors: Record<string, string> = {};
  if (timed) {
    const minutes = Number(draft.minutes);
    if (!draft.minutes || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
      errors.minutes = 'Enter 1–1,440 whole minutes';
  } else if (zones === null && (!Number.isInteger(distance) || distance < 1 || distance > 200000))
    errors.distance =
      draft.unit === 'mi' ? 'Enter a distance up to 124 miles' : 'Enter 1–200,000 whole meters';
  if (zones !== null) {
    for (const [zone, raw] of Object.entries(zones)) {
      const meters = raw.trim() ? Number(raw) : 0;
      if (
        !config.zones.includes(zone as Zone) ||
        !Number.isInteger(meters) ||
        meters < 0 ||
        meters > 200000
      )
        errors[`zone_${zone}`] = 'Enter 0–200,000 whole meters';
    }
    if (!activity || !rowing || timed)
      errors.zones = 'Zone meters are only allowed for rowing activities';
    else if (!Object.keys(zoneMeters).length)
      errors.zones = 'Enter at least one positive zone distance';
    else if (distance > 200000) errors.zones = 'Total meters must be 1–200,000';
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
    !Number.isFinite(Date.parse(draft.date)) ||
    new Date(draft.date).toISOString().slice(0, 10) !== draft.date ||
    draft.date < '2020-01-01' ||
    draft.date > addDays(config.today, 1)
  )
    errors.date = 'Choose a date between 2020 and tomorrow';
  if (!config.zones.includes(draft.zone)) errors.zone = 'Choose a valid zone';
  if (
    !timed &&
    draft.duration &&
    (duration === null || !Number.isInteger(duration) || duration < 1 || duration > 86400)
  )
    errors.duration = 'Enter a duration from 1 second to 24 hours';
  // Details typed for another activity stay in the draft but are not sent or validated.
  const splitShown = activity ? rowing && !timed : true;
  const rateShown = activity ? rowing : true;
  const split = !splitShown ? null : draft.split ? parseSplit(draft.split) : derivedSplit;
  if (
    (splitShown && draft.split && split === null) ||
    (split !== null && (!Number.isFinite(split) || split < 60 || split > 600))
  )
    errors.split = 'Enter a split from 1:00.0 to 10:00.0';
  for (const key of ['rate', 'hr'] as const)
    if (
      (key === 'hr' || rateShown) &&
      draft[key] &&
      (!Number.isInteger(Number(draft[key])) ||
        Number(draft[key]) < (key === 'rate' ? 10 : 30) ||
        Number(draft[key]) > (key === 'rate' ? 60 : 240))
    )
      errors[key] =
        key === 'rate'
          ? 'Enter a whole stroke rate from 10 to 60'
          : 'Enter a whole heart rate from 30 to 240';
  if (draft.title.trim().length > 120) errors.title = 'Keep the title to 120 characters';
  if (draft.notes.length > 2000) errors.notes = 'Keep notes to 2,000 characters';
  if (
    photos.length > 4 ||
    new Set(photos.map((photo) => photo.id ?? photo.file ?? photo.key)).size !== photos.length ||
    photos.some((photo) => photo.id !== undefined && (photo.id.length < 1 || photo.id.length > 200))
  )
    errors.photos = 'Choose up to four unique photos';
  const input: EntryInput = {
    date: draft.date,
    modality: activity ? BREAK_ACTIVITY_CONFIG[activity].modality : draft.modality,
    zone: activity ? 'E' : draft.zone,
    distance_m: distance,
    activity,
    zone_meters: zones !== null ? zoneMeters : null,
    duration_s: duration,
    avg_split_s: split,
    stroke_rate: rateShown && draft.rate ? Number(draft.rate) : null,
    avg_hr: draft.hr ? Number(draft.hr) : null,
    title: draft.title.trim() || suggestedTitle(draft),
    notes: draft.notes,
    visibility: 'team',
    preset_id: activity ? null : draft.preset,
  };
  return {
    errors,
    input,
    derivedSplit,
    equivalent: activity
      ? zones !== null
        ? zonedBreakMeters(activity, zoneMeters, config.break_factors, config.zone_factors)
        : breakMeters(activity, distance, duration, config.break_factors)
      : equivalentMeters(
          distance,
          draft.modality,
          draft.zone,
          config.mode_factors,
          config.zone_factors,
        ),
  };
}
