import { addDays } from '../../../shared/dates';
import { distanceForTarget } from '../../../shared/math';
import type { BreakActivity, Config, EntryModality, Modality } from '../../../shared/types';
import { BREAK_ACTIVITY_CONFIG } from '../../../shared/breakTraining';
export function daysLeft(today: string, start: string) {
  return Math.max(
    0,
    Math.min(7, Math.round((Date.parse(addDays(start, 7)) - Date.parse(today)) / 86400000)),
  );
}
export interface FinishOption {
  modality: EntryModality;
  label: string;
  /** Metres, or minutes when `minutes` is set. */
  distance: number;
  minutes?: boolean;
}
/** Ways to cover what is left of the weekly target, for the training mode in force. */
export function finishWeek(total: number, target: number, config: Config): FinishOption[] {
  const remaining = Math.max(0, target - total);
  if (config.training_mode === 'break')
    return (['erg', 'run', 'lift_plan'] as BreakActivity[]).map((activity) => {
      const { modality, label, basis } = BREAK_ACTIVITY_CONFIG[activity];
      return {
        modality,
        label,
        distance: remaining / config.break_factors[activity],
        minutes: basis === 'minutes',
      };
    });
  return (['erg', 'bike', 'run'] as Modality[]).map((modality) => ({
    modality,
    label: { erg: 'Erg', bike: 'Bike', run: 'Run' }[modality],
    distance: distanceForTarget(remaining, modality, 'E', config.mode_factors, config.zone_factors),
  }));
}
