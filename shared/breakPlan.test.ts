import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import {
  BREAK_GROUPS,
  BREAK_PLAN,
  BREAK_PLAN_END,
  BREAK_PLAN_START,
  breakPlanDay,
  breakPlanTitle,
  dayMeters,
  isOffDay,
  rosterBreakGroup,
} from './breakPlan';
import { ROSTER } from './seed';

/** Day totals in thousands, Monday to Sunday, read off the coaches' sheets (Sunday is off). */
const SHEET_DAYS: Record<string, number[][]> = {
  power: [
    [27, 18, 0, 18, 33, 18, 0],
    [33.5, 16, 35.5, 16, 0, 15, 0],
    [33.5, 18, 35.5, 18, 15, 14.5, 0],
  ],
  balanced: [
    [27, 18, 0, 15, 18, 21, 0],
    [20, 20, 19.5, 20, 0, 15, 0],
    [20, 18, 19, 18, 18, 14.5, 0],
  ],
  aerobic: [
    [27, 18, 0, 15, 18, 21, 0],
    [22, 20, 19.5, 20, 0, 14, 0],
    [22, 18, 19, 18, 18, 14.5, 0],
  ],
};
/** "Total Volume" / "Actual Meters" boxes on each sheet. */
const SHEET_WEEKS: Record<string, number[]> = {
  power: [129.5, 131.5, 150],
  balanced: [131, 144.5, 154],
  aerobic: [130, 144.5, 156],
};

describe('break plan', () => {
  it('matches every day and week total on the coaches sheets', () => {
    for (const group of BREAK_GROUPS) {
      const weeks = BREAK_PLAN[group].weeks;
      expect(weeks.map((w) => w.start)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
      expect(weeks.map((w) => w.days.map((d) => dayMeters(d) / 1000))).toEqual(SHEET_DAYS[group]);
      expect(weeks.map((w) => w.total_m / 1000)).toEqual(SHEET_WEEKS[group]);
    }
  });
  it('covers every date in the block once, Sundays off', () => {
    for (const group of BREAK_GROUPS) {
      const dates = BREAK_PLAN[group].weeks.flatMap((w) => w.days.map((d) => d.date));
      expect(dates[0]).toBe(BREAK_PLAN_START);
      expect(dates.at(-1)).toBe(BREAK_PLAN_END);
      expect(dates).toEqual(dates.map((_, i) => addDays(BREAK_PLAN_START, i)));
      for (const w of BREAK_PLAN[group].weeks) expect(isOffDay(w.days[6])).toBe(true);
    }
    expect(breakPlanDay('power', '2026-12-13')).toBeUndefined();
    expect(breakPlanDay('power', '2027-01-04')).toBeUndefined();
  });
  it('off days have no sessions; working days have text the API will accept', () => {
    for (const group of BREAK_GROUPS)
      for (const w of BREAK_PLAN[group].weeks)
        for (const d of w.days) {
          if (isOffDay(d)) {
            expect(d.sessions).toEqual([]);
            continue;
          }
          expect(d.sessions.length).toBeGreaterThan(0);
          expect(breakPlanTitle(group, d).length).toBeLessThanOrEqual(120);
          expect(dayMeters(d)).toBeLessThanOrEqual(200000);
        }
  });
  it('logs the two eights days as rowing and the rest on the erg', () => {
    for (const group of BREAK_GROUPS) {
      expect(breakPlanDay(group, '2026-12-14')?.activity).toBe('row');
      expect(breakPlanDay(group, '2026-12-15')?.activity).toBe('row');
      expect(breakPlanDay(group, '2026-12-17')?.activity).toBe('erg');
    }
  });
  it('maps all 31 athletes on the coaches lists to a seeded roster name', () => {
    const roster = new Set(ROSTER.map((r) => r.name.toLowerCase()));
    const listed = {
      power: 7,
      balanced: 18,
      aerobic: 6,
    };
    const counts = { power: 0, balanced: 0, aerobic: 0 };
    for (const name of roster) {
      const group = rosterBreakGroup(name);
      if (group) counts[group] += 1;
    }
    expect(counts).toEqual(listed);
    expect(rosterBreakGroup('  maxim   ERICSON ')).toBe('power');
    expect(rosterBreakGroup('Cal Berwick')).toBe('balanced');
    expect(rosterBreakGroup('Thomas Kelly')).toBe('aerobic');
    expect(rosterBreakGroup('Someone Else')).toBeNull();
    expect(rosterBreakGroup(null)).toBeNull();
  });
});
