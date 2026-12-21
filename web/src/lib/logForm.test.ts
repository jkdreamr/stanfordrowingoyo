import { beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../../../shared/types';
import { createMockApi } from '../mock/handlers';
import {
  BREAK_CATEGORIES,
  convertDistance,
  currentDraft,
  logDraft,
  logReceipt,
  logValues,
  suggestedTitle,
  withActivity,
  type LogDraft,
} from './logForm';
import { formatFactor } from './format';
import { MODE_FACTORS, ZONE_FACTORS } from '../../../shared/math';
let config: Config;
beforeAll(async () => {
  config = await (
    await createMockApi({ now: () => new Date('2026-11-06T18:00:00Z') }).handle(
      new Request('http://localhost/api/config'),
    )
  ).json();
});
describe('log form math and validation', () => {
  it('builds team-visible payloads without a visibility choice in the draft', () => {
    const draft = { ...logDraft(config.today), distance: '12000' };
    expect(draft).not.toHaveProperty('private');
    expect(logValues(draft, config).input.visibility).toBe('team');
  });
  it('preserves every shared zone factor and exact bike fractions in the receipt', () => {
    for (const [zone, factor] of Object.entries(ZONE_FACTORS)) {
      expect(Number(formatFactor(factor))).toBe(factor);
      expect(
        logReceipt(
          { ...logDraft(config.today), distance: '12000', zone: zone as keyof typeof ZONE_FACTORS },
          config,
        ),
      ).toContain(`Zone ${zone} ${factor} =`);
    }
    const draft = { ...logDraft(config.today), distance: '12000', zone: 'D' as const };
    expect(logReceipt(draft, config)).toBe('12,000 m × Erg 1 × Zone D 1.35 = 16,200 E-meters');
    expect(logReceipt({ ...draft, modality: 'bike', distance: '60000', zone: 'E' }, config)).toBe(
      '60,000 m × Bike 1/3 × Zone E 1 = 20,000 E-meters',
    );
    expect(logReceipt({ ...draft, modality: 'bike', distance: '1000', zone: 'E' }, config)).toBe(
      '1,000 m × Bike 1/3 × Zone E 1 ≈ 333 E-meters',
    );
    for (const [mode, factor] of Object.entries(MODE_FACTORS))
      expect(formatFactor(factor)).toBe(mode === 'bike' ? '1/3' : String(factor));
    for (const factor of [0.3335, 1.23456789]) expect(formatFactor(factor)).toBe(String(factor));
    for (const factor of [NaN, Infinity]) expect(formatFactor(factor)).toBe('—');
  });
  it('uses a neutral title until a finite positive distance exists', () => {
    for (const distance of ['', '0', '-1', 'bad'])
      expect(suggestedTitle({ ...logDraft(config.today), distance })).toBe('e.g. 3x6k E');
    expect(suggestedTitle({ ...logDraft(config.today), distance: '6000' })).toBe('6,000 m E Erg');
  });
  it('uses configured factors for equivalent preview and derives an erg split', () => {
    const draft = {
      ...logDraft(config.today),
      distance: '12',
      unit: 'km' as const,
      duration: '48:00',
    };
    const values = logValues(draft, {
      ...config,
      mode_factors: { ...config.mode_factors, erg: 2 },
    });
    expect(values.equivalent).toBe(24000);
    expect(values.derivedSplit).toBe(120);
    expect(values.input.avg_split_s).toBe(120);
    expect(values.errors).toEqual({});
  });
  it('accepts a split override and leaves non-erg derived splits empty', () => {
    const draft = {
      ...logDraft(config.today),
      distance: '12000',
      duration: '48:00',
      split: '1:59.5',
    };
    expect(logValues(draft, config).input.avg_split_s).toBe(119.5);
    expect(logValues({ ...draft, modality: 'bike', split: '' }, config).derivedSplit).toBeNull();
  });
  it('rejects empty/out-of-range distance, invalid dates and optional detail values', () => {
    for (const distance of ['', '0', '-1', '200001', '1.5', 'no'])
      expect(
        logValues({ ...logDraft(config.today), distance }, config).errors.distance,
      ).toBeTruthy();
    const result = logValues(
      {
        ...logDraft(config.today),
        distance: '12000',
        date: '2026-02-30',
        duration: '1:99',
        split: 'bad',
        rate: '0',
        hr: '-2',
      },
      config,
    );
    expect(Object.keys(result.errors)).toEqual(['date', 'duration', 'split', 'rate', 'hr']);
  });
  it('accepts tomorrow but not later, prevents pre-2020 dates, and initializes formulas', () => {
    for (const date of ['2019-12-31', '2026-11-08'])
      expect(
        logValues({ ...logDraft(config.today), distance: '1000', date }, config).errors.date,
      ).toBeTruthy();
    expect(
      logValues({ ...logDraft(config.today), distance: '200000', date: '2026-11-07' }, config)
        .errors,
    ).toEqual({});
    const preset = { ...config.presets[0], distance_m: null };
    expect(logDraft(config.today, undefined, preset).distance).toBe('');
  });
  it('matches inclusive worker bounds for optional metrics and text', () => {
    const base = { ...logDraft(config.today), distance: '1000' };
    for (const [key, valid, invalid] of [
      ['duration', ['', '1', '86400', '24:00:00'], ['0', '86401', '24:00:01', '1.5', 'bad']],
      ['split', ['', '1:00', '10:00', '1:00.1'], ['0:59.9', '10:00.1', 'bad']],
      ['rate', ['', '10', '60'], ['9', '61', '10.5', 'NaN', 'Infinity']],
      ['hr', ['', '30', '240'], ['29', '241', '30.5', 'NaN', 'Infinity']],
      ['title', ['', 'x'.repeat(120), ' ' + 'x'.repeat(120) + ' '], ['x'.repeat(121)]],
      ['notes', ['', 'x'.repeat(2000)], ['x'.repeat(2001)]],
    ] as const) {
      for (const value of valid)
        expect(
          logValues({ ...base, [key]: value }, config).errors[key],
          `${key}: ${value}`,
        ).toBeUndefined();
      for (const value of invalid)
        expect(
          logValues({ ...base, [key]: value }, config).errors[key],
          `${key}: ${value}`,
        ).toBeTruthy();
    }
    expect(logValues({ ...base, duration: '1' }, config).errors.split).toBeTruthy();
    expect(logValues({ ...base, duration: '86400' }, config).errors.split).toBeTruthy();
  });
  it('accepts distance and date endpoints and enforces unique photo count/ID bounds', () => {
    const base = { ...logDraft(config.today), distance: '1000' };
    for (const distance of ['1', '200000'])
      expect(logValues({ ...base, distance }, config).errors.distance).toBeUndefined();
    for (const date of ['2020-01-01', '2026-11-07'])
      expect(logValues({ ...base, date }, config).errors.date).toBeUndefined();
    for (const date of ['2019-12-31', '2026-11-08', '2026-02-30', 'bad', ''])
      expect(logValues({ ...base, date }, config).errors.date).toBeTruthy();
    const photos = Array.from({ length: 4 }, (_, i) => ({ key: String(i), id: String(i) }));
    expect(logValues(base, config, []).errors.photos).toBeUndefined();
    expect(logValues(base, config, photos).errors.photos).toBeUndefined();
    expect(logValues(base, config, [...photos, { key: '5' }]).errors.photos).toBeTruthy();
    expect(logValues(base, config, [photos[0], photos[0]]).errors.photos).toBeTruthy();
    for (const id of ['', 'x'.repeat(201)])
      expect(logValues(base, config, [{ key: 'photo', id }]).errors.photos).toBeTruthy();
    expect(
      logValues(base, config, [{ key: 'photo', id: 'x'.repeat(200) }]).errors.photos,
    ).toBeUndefined();
  });
});
describe('break training log form', () => {
  const start = () => logDraft(config.today, undefined, undefined, 'break');
  it('starts on erg and groups every activity under seven choices', () => {
    expect(start().activity).toBe('erg');
    expect(logDraft(config.today).activity).toBeNull();
    expect(BREAK_CATEGORIES.map((c) => c.modality)).toEqual([
      'erg',
      'row',
      'lift',
      'run',
      'bike',
      'swim',
      'other',
    ]);
    expect(BREAK_CATEGORIES.flatMap((c) => c.activities)).toHaveLength(13);
  });
  it('scores distance activities on meters and sends the derived modality', () => {
    const values = logValues({ ...start(), activity: 'row_pieces', distance: '10000' }, config);
    expect(values.errors).toEqual({});
    expect(values.equivalent).toBe(11000);
    expect(values.input).toMatchObject({
      activity: 'row_pieces',
      modality: 'row',
      zone: 'E',
      distance_m: 10000,
      preset_id: null,
    });
  });
  it('restores and keeps per-zone draft meters with activity changes', () => {
    const restored = logDraft(
      config.today,
      {
        activity: 'erg',
        distance_m: 18000,
        zone_meters: { E: 6000, D: 12000 },
      } as never,
      undefined,
      'break',
    );
    expect(restored).toMatchObject({
      zones: { E: '6000', D: '12000' },
      distance: '18000',
      unit: 'm',
    });
    const oldDraft: Partial<LogDraft> = { ...logDraft(config.today), activity: 'erg' };
    delete oldDraft.zones;
    expect(
      currentDraft(oldDraft as never, logDraft(config.today), 'break', false).zones,
    ).toBeNull();
    expect(
      withActivity(
        { ...logDraft(config.today, undefined, undefined, 'break'), zones: { E: '6000' } },
        'run',
      ).zones,
    ).toEqual({ E: '6000' });
  });
  it('keeps zoned scoring across activity switches but scores Run by distance', () => {
    const erg = {
      ...start(),
      zones: { E: '6000', D: '12000' },
      distance: '18000',
    };
    expect(logValues(erg, config).equivalent).toBe(22200);

    const run = withActivity(erg, 'run');
    const runValues = logValues(run, config);
    expect(run.zones).toEqual(erg.zones);
    expect(runValues.input).toMatchObject({ distance_m: 18000, zone_meters: null });
    expect(runValues.equivalent).toBe(Math.round(18000 * config.break_factors.run));

    const resumedErg = withActivity(run, 'erg');
    expect(resumedErg.zones).toEqual(erg.zones);
    expect(logValues(resumedErg, config).equivalent).toBe(22200);
  });
  it('preserves Run miles through a zoned Erg activity switch', () => {
    const erg = {
      ...start(),
      zones: { E: '6000', D: '12000' },
      distance: '18000',
    };
    const run = { ...withActivity(erg, 'run'), unit: 'mi' as const, distance: '5' };
    const resumedErg = withActivity(run, 'erg');

    expect(resumedErg).toMatchObject({ unit: 'mi', distance: '5' });
    expect(logValues(resumedErg, config).input).toMatchObject({
      distance_m: 18000,
      zone_meters: { E: 6000, D: 12000 },
    });
    expect(logValues(resumedErg, config).equivalent).toBe(22200);

    const resumedRun = withActivity(resumedErg, 'run');
    expect(resumedRun).toMatchObject({ unit: 'mi', distance: '5' });
    expect(logValues(resumedRun, config).input).toMatchObject({
      distance_m: 8047,
      zone_meters: null,
    });
  });
  it('scores timed activities on minutes and requires them', () => {
    const lift = { ...start(), activity: 'lift_plan' as const };
    expect(logValues(lift, config).errors.minutes).toBeTruthy();
    for (const minutes of ['0', '1.5', '1441', 'abc'])
      expect(logValues({ ...lift, minutes }, config).errors.minutes, minutes).toBeTruthy();
    const values = logValues({ ...lift, minutes: '60', split: 'junk', rate: '999' }, config);
    expect(values.errors).toEqual({});
    expect(values.equivalent).toBe(7890);
    expect(values.input).toMatchObject({
      activity: 'lift_plan',
      modality: 'lift',
      distance_m: 0,
      duration_s: 3600,
      avg_split_s: null,
      stroke_rate: null,
    });
    expect(logReceipt({ ...lift, minutes: '60' }, config)).toBe(
      '60 min × Lift from plan 131.5 = 7,890 E-meters',
    );
    expect(suggestedTitle({ ...lift, minutes: '60' })).toBe('60 min Lift from plan');
  });
  it('logs runs in miles', () => {
    const run = { ...start(), activity: 'run' as const, unit: 'mi' as const, distance: '5' };
    const values = logValues(run, config);
    expect(values.errors).toEqual({});
    expect(values.input.distance_m).toBe(8047);
    expect(values.equivalent).toBe(10059);
    expect(convertDistance(run, 'km')).toBe('8.047');
    expect(convertDistance({ distance: '8047', unit: 'm' }, 'mi')).toBe('5.0002');
    const miles = convertDistance({ distance: '10000', unit: 'm' }, 'mi');
    expect(convertDistance({ distance: miles, unit: 'mi' }, 'm')).toBe('10000');
    expect(withActivity(run, 'erg')).toMatchObject({ unit: 'm', distance: '8047' });
    expect(logValues({ ...run, distance: '200' }, config).errors.distance).toContain('miles');
  });
  it('moves stored drafts onto the team’s current mode without touching edits', () => {
    const legacy: Partial<LogDraft> = { ...logDraft(config.today), distance: '5000' };
    delete legacy.activity;
    delete legacy.minutes;
    const oyo = currentDraft(legacy as never, logDraft(config.today), 'oyo', false);
    expect(oyo).toMatchObject({ activity: null, minutes: '', distance: '5000' });
    expect(currentDraft(legacy as never, start(), 'break', false).activity).toBe('erg');
    expect(
      currentDraft({ ...legacy, modality: 'run' } as never, start(), 'break', false).activity,
    ).toBe('run');
    expect(
      currentDraft(
        { ...start(), activity: 'run', unit: 'mi', distance: '5' },
        logDraft(config.today),
        'oyo',
        false,
      ),
    ).toMatchObject({ activity: null, modality: 'run', unit: 'm', distance: '8047' });
    expect(
      currentDraft({ ...start(), activity: 'swim' }, logDraft(config.today), 'oyo', false).activity,
    ).toBeNull();
    expect(
      currentDraft({ ...start(), activity: 'swim' }, logDraft(config.today), 'oyo', true).activity,
    ).toBe('swim');
  });
  it('opens presets on their break activity', () => {
    const preset = { id: 'p', name: '10k run', modality: 'run', zone: 'E', distance_m: 10000 };
    expect(logDraft(config.today, undefined, preset as never, 'break')).toMatchObject({
      activity: 'run',
      distance: '10000',
    });
  });
});
