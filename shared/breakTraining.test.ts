import { describe, expect, it } from 'vitest';
import {
  BREAK_ACTIVITIES,
  BREAK_ACTIVITY_CONFIG,
  BREAK_FACTORS,
  breakMeters,
} from './breakTraining';

describe('break training scoring', () => {
  it('matches the summer app: 1 point is 1,000 E-meters', () => {
    expect(breakMeters('erg', 10000, null)).toBe(10000);
    expect(breakMeters('row_pieces', 10000, 2400)).toBe(11000);
    expect(breakMeters('run', 8000, null)).toBe(10000);
    expect(breakMeters('lift_plan', 0, 3600)).toBe(7890);
    expect(breakMeters('lift_own', 0, 3600)).toBe(5523);
    expect(breakMeters('bike_stationary', 0, 3600)).toBe(12624);
    expect(breakMeters('bike_outdoor', 0, 3600)).toBe(10257);
    expect(breakMeters('swim', 0, 1800)).toBe(7496);
    expect(breakMeters('ball_sports', 0, 3600)).toBe(5523);
    expect(breakMeters('ski_downhill', 0, 3600)).toBe(3156);
    expect(breakMeters('ski_cross_country', 0, 3600)).toBe(12624);
  });
  it('ignores distance for minutes activities and duration for distance activities', () => {
    expect(breakMeters('lift_plan', 5000, 600)).toBe(1315);
    expect(breakMeters('erg', 5000, 600)).toBe(5000);
    expect(breakMeters('swim', 0, null)).toBe(0);
  });
  it('uses configured factors and covers every activity', () => {
    expect(breakMeters('run', 1000, null, { ...BREAK_FACTORS, run: 2 })).toBe(2000);
    for (const activity of BREAK_ACTIVITIES) {
      expect(BREAK_FACTORS[activity]).toBe(BREAK_ACTIVITY_CONFIG[activity].factor);
      expect(BREAK_ACTIVITY_CONFIG[activity].label).not.toBe('');
    }
  });
});
