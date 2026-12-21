import { ZONE_FACTORS } from './math';
import type { BreakActivity, EntryModality, GroupKey, Zone } from './types';

export interface BreakActivityConfig {
  label: string;
  /** Short name of the option within its modality, where the modality has more than one. */
  variant?: string;
  modality: EntryModality;
  /** Distance activities score metres logged; minutes activities score time. */
  basis: 'distance' | 'minutes';
  /** Default E-meters per metre (distance) or per minute (minutes). */
  factor: number;
}
/** Break training activities, scored like the summer app (1 point there = 1,000 E-meters here). */
export const BREAK_ACTIVITY_CONFIG: Record<BreakActivity, BreakActivityConfig> = {
  erg: { label: 'Erg', variant: 'Steady', modality: 'erg', basis: 'distance', factor: 1 },
  erg_pieces: {
    label: 'Erg with pieces',
    variant: 'With pieces',
    modality: 'erg',
    basis: 'distance',
    factor: 1.1,
  },
  row: { label: 'Row', variant: 'Steady', modality: 'row', basis: 'distance', factor: 1 },
  row_pieces: {
    label: 'Row with pieces',
    variant: 'With pieces',
    modality: 'row',
    basis: 'distance',
    factor: 1.1,
  },
  lift_plan: {
    label: 'Lift from plan',
    variant: 'From plan',
    modality: 'lift',
    basis: 'minutes',
    factor: 131.5,
  },
  lift_own: {
    label: 'Own lift',
    variant: 'Own',
    modality: 'lift',
    basis: 'minutes',
    factor: 92.05,
  },
  run: { label: 'Run', modality: 'run', basis: 'distance', factor: 1.25 },
  bike_stationary: {
    label: 'Stationary bike',
    variant: 'Stationary',
    modality: 'bike',
    basis: 'minutes',
    factor: 210.4,
  },
  bike_outdoor: {
    label: 'Outdoor bike',
    variant: 'Outdoor',
    modality: 'bike',
    basis: 'minutes',
    factor: 170.95,
  },
  swim: { label: 'Swim', modality: 'swim', basis: 'minutes', factor: 249.85 },
  ball_sports: {
    label: 'Ball sports',
    variant: 'Ball sports',
    modality: 'other',
    basis: 'minutes',
    factor: 92.05,
  },
  ski_downhill: {
    label: 'Downhill ski',
    variant: 'Downhill ski',
    modality: 'other',
    basis: 'minutes',
    factor: 52.6,
  },
  ski_cross_country: {
    label: 'Cross-country ski',
    variant: 'XC ski',
    modality: 'other',
    basis: 'minutes',
    factor: 210.4,
  },
};
export const BREAK_ACTIVITIES = Object.keys(BREAK_ACTIVITY_CONFIG) as BreakActivity[];
export const BREAK_FACTORS = Object.fromEntries(
  BREAK_ACTIVITIES.map((activity) => [activity, BREAK_ACTIVITY_CONFIG[activity].factor]),
) as Record<BreakActivity, number>;
export const BREAK_GROUP_TARGETS: Record<GroupKey, number> = {
  frosh: 100000,
  normal: 120000,
  u23: 140000,
};
export const BREAK_MIN_SECONDS = 60;
/** E-meters for a break training workout: metres or minutes times the activity factor. */
export function breakMeters(
  activity: BreakActivity,
  distance_m: number,
  duration_s: number | null,
  factors: Record<BreakActivity, number> = BREAK_FACTORS,
): number {
  const amount =
    BREAK_ACTIVITY_CONFIG[activity].basis === 'distance' ? distance_m : (duration_s ?? 0) / 60;
  return Math.round(amount * factors[activity]);
}
export function zonedBreakMeters(
  activity: BreakActivity,
  zoneMeters: Partial<Record<Zone, number>>,
  factors: Record<BreakActivity, number> = BREAK_FACTORS,
  zones: Record<Zone, number> = ZONE_FACTORS,
): number {
  let sum = 0;
  for (const [zone, meters] of Object.entries(zoneMeters) as [Zone, number][])
    sum += meters * zones[zone];
  return Math.round(sum * factors[activity]);
}
