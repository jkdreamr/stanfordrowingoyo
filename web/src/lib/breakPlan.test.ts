import { describe, expect, it } from 'vitest';
import { breakPlanDay, breakPlanTitle } from '../../../shared/breakPlan';
import { logDraft, logReceipt, logValues } from './logForm';
import {
  breakDayLink,
  breakPlanActive,
  catchUpDays,
  loggedEntry,
  nextWorkingDay,
  otherRowing,
  plannedDraft,
  thousands,
} from './breakPlan';
import type { Config } from '../../../shared/types';
import { BREAK_FACTORS } from '../../../shared/breakTraining';
import { MODE_FACTORS, ZONE_FACTORS, ZONES } from '../../../shared/math';

const base = logDraft('2026-12-17', undefined, undefined, 'break');
const title = (group: 'power' | 'balanced' | 'aerobic', date: string) =>
  breakPlanTitle(group, breakPlanDay(group, date)!);

describe('break plan logging', () => {
  it('prefills the day: activity, meters, date and title, leaving notes to the rower', () => {
    const draft = plannedDraft(base, 'power', '2026-12-18', '2026-12-18')!;
    expect(draft).toMatchObject({
      activity: 'erg',
      distance: '33000',
      zones: { E: '11000', D: '13500', C: '8500' },
      unit: 'm',
      date: '2026-12-18',
      title: 'Power plan · Double Threshold Day',
      preset: null,
    });
    expect(draft.notes).toBe('');
    expect(plannedDraft(base, 'balanced', '2026-12-14', '2026-12-18')!.activity).toBe('row');
  });
  it('scores the planned meters 1:1 with the default break factors', () => {
    const draft = plannedDraft(base, 'aerobic', '2026-12-17', '2026-12-17')!;
    const config = {
      break_factors: BREAK_FACTORS,
      today: '2026-12-17',
      zones: ZONES,
      mode_factors: MODE_FACTORS,
      zone_factors: ZONE_FACTORS,
    } as unknown as Config;
    const values = logValues(draft, config, []);
    expect(values.errors).toEqual({});
    expect(values.equivalent).toBe(15000);
    expect(values.input.activity).toBe('erg');
    expect(values.input.distance_m).toBe(15000);
  });
  it('prefills and scores the aerobic E/D session by zone', () => {
    const draft = plannedDraft(base, 'aerobic', '2026-12-18', '2026-12-18')!;
    const config = {
      break_factors: BREAK_FACTORS,
      today: '2026-12-18',
      zones: ZONES,
      mode_factors: MODE_FACTORS,
      zone_factors: ZONE_FACTORS,
    } as unknown as Config;
    const values = logValues(draft, config);
    expect(draft).toMatchObject({
      zones: { E: '6000', D: '12000' },
      distance: '18000',
      unit: 'm',
    });
    expect(values.errors).toEqual({});
    expect(values.equivalent).toBe(22200);
    expect(values.input).toMatchObject({
      distance_m: 18000,
      zone_meters: { E: 6000, D: 12000 },
    });
    expect(logReceipt(draft, config)).toContain('22,200 E-meters');
  });
  it('gives no draft for off days, future days or dates outside the block', () => {
    expect(plannedDraft(base, 'power', '2026-12-16', '2026-12-16')).toBeUndefined();
    expect(plannedDraft(base, 'power', '2026-12-20', '2026-12-21')).toBeUndefined();
    expect(plannedDraft(base, 'power', '2026-12-19', '2026-12-18')).toBeUndefined();
    expect(plannedDraft(base, 'power', '2027-01-04', '2027-01-04')).toBeUndefined();
    expect(plannedDraft(base, 'power', 'nonsense', '2026-12-18')).toBeUndefined();
  });
  it('treats a day as logged only for the same date and title', () => {
    const day = breakPlanDay('power', '2026-12-17')!;
    const entry = { date: '2026-12-17', title: title('power', '2026-12-17') };
    expect(loggedEntry([entry], 'power', day)).toBe(entry);
    expect(loggedEntry([{ ...entry, date: '2026-12-19' }], 'power', day)).toBeUndefined();
    expect(loggedEntry([{ ...entry, title: 'Erg' }], 'power', day)).toBeUndefined();
  });
  it('lists unlogged working days from the last six days, oldest first', () => {
    // Break training starts Thursday Dec 17: the Mon/Tue team practices are never "missed".
    expect(catchUpDays('power', '2026-12-17', [])).toEqual([]);
    expect(catchUpDays('power', '2026-12-19', []).map((d) => d.date)).toEqual([
      '2026-12-17',
      '2026-12-18',
    ]);
    const logged = [
      { date: '2026-12-17', title: title('power', '2026-12-17'), modality: 'erg' as const },
    ];
    expect(catchUpDays('power', '2026-12-19', logged).map((d) => d.date)).toEqual(['2026-12-18']);
    // Monday Dec 21 reaches back into last week but not before Thursday Dec 17.
    expect(catchUpDays('balanced', '2026-12-21', []).map((d) => d.date)).toEqual([
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
    ]);
    expect(catchUpDays('power', '2026-12-14', [])).toEqual([]);
  });
  it('counts erg and row workouts logged by hand, so nobody logs a day twice', () => {
    const day = breakPlanDay('power', '2026-12-15')!;
    const byHand = [
      { date: '2026-12-15', title: 'Eights', modality: 'row' as const },
      { date: '2026-12-15', title: 'Lift', modality: 'lift' as const },
      { date: '2026-12-14', title: 'Erg', modality: 'erg' as const },
    ];
    expect(otherRowing(byHand, 'power', day).map((e) => e.title)).toEqual(['Eights']);
    const lateByHand = [
      { date: '2026-12-17', title: 'Erg', modality: 'erg' as const },
      { date: '2026-12-18', title: 'Row', modality: 'row' as const },
    ];
    expect(catchUpDays('power', '2026-12-19', lateByHand)).toEqual([]);
    const liftOnly = [{ date: '2026-12-18', title: 'Lift', modality: 'lift' as const }];
    expect(catchUpDays('power', '2026-12-19', liftOnly).map((d) => d.date)).toEqual([
      '2026-12-17',
      '2026-12-18',
    ]);
    const plan = {
      date: '2026-12-15',
      title: title('power', '2026-12-15'),
      modality: 'row' as const,
    };
    expect(otherRowing([plan], 'power', day)).toEqual([]);
  });
  it('finds the next working day and the active window', () => {
    expect(nextWorkingDay('power', '2026-12-16')?.date).toBe('2026-12-17');
    expect(nextWorkingDay('aerobic', '2026-12-24')?.date).toBe('2026-12-26');
    expect(nextWorkingDay('power', '2027-01-02')).toBeUndefined();
    expect(breakPlanActive('2026-12-13')).toBe(false);
    expect(breakPlanActive('2026-12-14')).toBe(true);
    expect(breakPlanActive('2027-01-09')).toBe(true);
    expect(breakPlanActive('2027-01-10')).toBe(false);
  });
  it('formats links and thousands', () => {
    expect(breakDayLink('2026-12-17')).toBe('/log?breakday=2026-12-17');
    expect(thousands(13500)).toBe('13.5k');
    expect(thousands(18000)).toBe('18k');
  });
});
