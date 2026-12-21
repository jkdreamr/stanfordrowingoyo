import { addDays } from '../../../shared/dates';
import {
  BREAK_PLAN,
  BREAK_PLAN_END,
  BREAK_PLAN_START,
  BREAK_PLAN_ZONES,
  breakPlanDay,
  breakPlanTitle,
  dayMeters,
  isOffDay,
  type BreakPlanDay,
  type BreakPlanZone,
} from '../../../shared/breakPlan';
import type { BreakGroup, Entry } from '../../../shared/types';
import type { LogDraft } from './logForm';

/** How many days back the catch-up list reaches. */
export const CATCH_UP_DAYS = 6;

export function breakDayLink(date: string) {
  return `/log?breakday=${encodeURIComponent(date)}`;
}
/** The Log form for a plan day: activity, date, zone meters and title. Notes stay the rower's. */
export function plannedDraft(base: LogDraft, group: BreakGroup, date: string, today: string) {
  const day = breakPlanDay(group, date);
  if (!day || isOffDay(day) || date > today) return undefined;
  return {
    ...base,
    activity: day.activity,
    zones: Object.fromEntries(
      BREAK_PLAN_ZONES.filter((zone) => (day.zones[zone] ?? 0) > 0).map((zone) => [
        zone,
        String(day.zones[zone]),
      ]),
    ),
    minutes: '',
    distance: String(dayMeters(day)),
    unit: 'm' as const,
    date,
    title: breakPlanTitle(group, day),
    preset: null,
  };
}
/** The rower's workout for a plan day: same date and the plan title. */
export function loggedEntry<T extends Pick<Entry, 'date' | 'title'>>(
  entries: readonly T[],
  group: BreakGroup,
  day: BreakPlanDay,
): T | undefined {
  const title = breakPlanTitle(group, day);
  return entries.find((e) => e.date === day.date && e.title.trim() === title);
}
/**
 * Erg and row workouts on the day that were not logged from the plan. Rowers logged by hand before
 * the plan existed (and may still), so these warn against logging the same session twice.
 */
export function otherRowing<T extends Pick<Entry, 'date' | 'title' | 'modality'>>(
  entries: readonly T[],
  group: BreakGroup,
  day: BreakPlanDay,
): T[] {
  const plan = loggedEntry(entries, group, day);
  return entries.filter(
    (e) => e !== plan && e.date === day.date && (e.modality === 'erg' || e.modality === 'row'),
  );
}
/**
 * Working days in the last CATCH_UP_DAYS days, oldest first, with nothing logged: no plan workout and
 * no erg or row workout that day.
 */
export function catchUpDays<T extends Pick<Entry, 'date' | 'title' | 'modality'>>(
  group: BreakGroup,
  today: string,
  entries: readonly T[],
): BreakPlanDay[] {
  const days: BreakPlanDay[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back -= 1) {
    const day = breakPlanDay(group, addDays(today, -back));
    if (
      day &&
      day.date >= BREAK_PLAN[group].starts &&
      !isOffDay(day) &&
      !loggedEntry(entries, group, day) &&
      !otherRowing(entries, group, day).length
    )
      days.push(day);
  }
  return days;
}
/** Whether Home should show the break plan card: during the block and the catch-up week after. */
export function breakPlanActive(today: string) {
  return today >= BREAK_PLAN_START && today <= addDays(BREAK_PLAN_END, CATCH_UP_DAYS);
}
export function nextWorkingDay(group: BreakGroup, today: string): BreakPlanDay | undefined {
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const day = breakPlanDay(group, addDays(today, ahead));
    if (day && !isOffDay(day)) return day;
  }
  return undefined;
}
export function zoneMeters(day: BreakPlanDay): { zone: BreakPlanZone; meters: number }[] {
  return BREAK_PLAN_ZONES.filter((zone) => (day.zones[zone] ?? 0) > 0).map((zone) => ({
    zone,
    meters: day.zones[zone]!,
  }));
}
/** "18k", "13.5k". */
export function thousands(meters: number) {
  return `${Number((meters / 1000).toFixed(1)).toLocaleString('en-US')}k`;
}
