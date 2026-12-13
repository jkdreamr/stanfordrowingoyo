import { BREAK_ACTIVITY_CONFIG } from '../../../shared/breakTraining';
import type { Entry, EntryModality } from '../../../shared/types';
import { formatKm, formatNumber } from './format';

export const MODALITIES: EntryModality[] = ['erg', 'row', 'lift', 'run', 'bike', 'swim', 'other'];
export const MODALITY_LABELS: Record<EntryModality, string> = {
  erg: 'Erg',
  row: 'Row',
  lift: 'Lift',
  run: 'Run',
  bike: 'Bike',
  swim: 'Swim',
  other: 'Other',
};
type Work = Pick<Entry, 'activity' | 'modality' | 'distance_m' | 'duration_s'>;
/** Break training workouts scored on minutes have no meaningful distance or zone. */
export function isTimed(entry: Pick<Entry, 'activity'>) {
  return !!entry.activity && BREAK_ACTIVITY_CONFIG[entry.activity].basis === 'minutes';
}
export function entryKind(entry: Pick<Entry, 'activity' | 'modality'>) {
  return entry.activity
    ? BREAK_ACTIVITY_CONFIG[entry.activity].label
    : MODALITY_LABELS[entry.modality];
}
export function formatMinutes(seconds: number) {
  return `${formatNumber(Math.round(seconds / 60))} min`;
}
/** The work a session is measured by: minutes for timed break training, otherwise distance. */
export function entryAmount(entry: Work) {
  return isTimed(entry) ? formatMinutes(entry.duration_s ?? 0) : formatKm(entry.distance_m);
}
/** Erg, bike and run always show; break training modalities only once they hold volume. */
export function shownModalities(totals: Partial<Record<EntryModality, number>>) {
  return MODALITIES.filter(
    (modality) =>
      modality === 'erg' ||
      modality === 'bike' ||
      modality === 'run' ||
      (totals[modality] ?? 0) > 0,
  );
}
