import { addDays } from './dates';
import type { BreakGroup } from './types';

/** Zones on the coaches' sheets. B1/B2 and A1/A2 are summed into B and A. */
export type BreakPlanZone = 'R' | 'E' | 'D' | 'C' | 'B' | 'A';
export const BREAK_PLAN_ZONES: BreakPlanZone[] = ['R', 'E', 'D', 'C', 'B', 'A'];
export interface BreakPlanSession {
  /** AM or PM; a double threshold day has both. */
  slot: 'AM' | 'PM';
  lines: string[];
}
export interface BreakPlanDay {
  date: string;
  /** Short name shown on cards and used in the logged title, e.g. "E - 18k C2 Erg". */
  headline: string;
  sessions: BreakPlanSession[];
  /** Planned meters by zone for the whole day; empty on an off day. */
  zones: Partial<Record<BreakPlanZone, number>>;
  /** What "I did it" logs: on the water for the eights days, otherwise the erg. */
  activity: 'erg' | 'row';
}
export interface BreakPlanWeek {
  /** Monday. */
  start: string;
  /** Monday to Sunday; off days included with no zones. */
  days: BreakPlanDay[];
  /** Extra E the sheet adds on top of the daily sessions, done on any days that week. */
  extra_e_m: number;
  /** The sheet's weekly volume: daily sessions plus extra E. */
  total_m: number;
  /** The "within this week" instructions under the schedule. */
  notes: string[];
}
export interface BreakGroupConfig {
  label: string;
  /** First day of break training; earlier days on the sheet were team practice, never "missed". */
  starts: string;
  weeks: BreakPlanWeek[];
}

export const BREAK_GROUPS: BreakGroup[] = ['power', 'balanced', 'aerobic'];
export const BREAK_PLAN_START = '2026-12-14';
export const BREAK_PLAN_END = '2027-01-03';
/** Break training starts Thursday Dec 17; Mon/Tue Dec 14–15 on the sheets are team practice. */
export const BREAK_TRAINING_START = '2026-12-17';

type Zones = Partial<Record<BreakPlanZone, number>>;
/** Sheets give thousands of meters; store whole meters. */
const k = (zones: Zones): Zones =>
  Object.fromEntries(
    Object.entries(zones).map(([zone, value]) => [zone, Math.round((value ?? 0) * 1000)]),
  );
interface DayInput {
  headline: string;
  am?: string[];
  pm?: string[];
  zones: Zones;
  activity?: 'erg' | 'row';
}
const off: DayInput = { headline: 'Off', zones: {} };
function day(input: DayInput) {
  return input;
}
function week(start: string, days: DayInput[], extraE: number, notes: string[]): BreakPlanWeek {
  const built = [...days, off].map((input, index): BreakPlanDay => ({
    date: addDays(start, index),
    headline: input.headline,
    sessions: [
      ...(input.am ? [{ slot: 'AM' as const, lines: input.am }] : []),
      ...(input.pm ? [{ slot: 'PM' as const, lines: input.pm }] : []),
    ],
    zones: k(input.zones),
    activity: input.activity ?? 'erg',
  }));
  const extra_e_m = Math.round(extraE * 1000);
  return {
    start,
    days: built,
    extra_e_m,
    total_m: built.reduce((sum, d) => sum + dayMeters(d), 0) + extra_e_m,
    notes,
  };
}

// Sessions every group shares.
const eightsMon = day({
  headline: '16k Eights at BH, 2k pieces at RWS',
  am: ['8:00 @ BH - 16k Eights', 'E/D - 16k Eights', 'Load Eights for RWS'],
  pm: ['14:30 @ RWS', 'C/B 2 x 2000m - 26/28/30/32', '500/500/500/500'],
  zones: { R: 2, E: 21, C: 2, B: 2 },
  activity: 'row',
});
const eightsTue = day({
  headline: '18k Eights at BH',
  am: [
    '8:00 @ BH - 18k Eights',
    '1) E - Long w/up drilling',
    "2) A - 2x (7 x 1' on/1' off)",
    '1st: 24/26/28/26/28/30/26',
    '2nd: 28/30/32/30/32/34/36',
  ],
  zones: { R: 3, E: 10.5, A: 4.5 },
  activity: 'row',
});
const rehearsal = (e: string) =>
  day({
    headline: 'B - 6k Rehearsal',
    am: [
      `1) E - 3k w/up ${e} of CP w/ bursts to 6k`,
      "2) B - 3 x 2000m, r5' - 30-34spm (target test rate) - row 1st/2nd/3rd 2ks like you will in Dec test",
      `3) E - 3k cool down ${e} of CP`,
    ],
    zones: { R: 2.5, E: 6, B: 6 },
  });
const fourMinutes = (e: string) =>
  day({
    headline: "B - 5 x 4', r3' - C2",
    am: [
      `1) E - 3k w/up ${e} of CP w/ bursts to 6k`,
      "2) B - 5 x 4', r3' - at Nov 6k split, 30-33spm",
      '3) E - 3k - cool down at 70% of CP - damper to 1',
    ],
    zones: { R: 3, E: 6, B: 6 },
  });
const steady = (headline: string, lines: string[], meters: number) =>
  day({ headline, am: lines, zones: { E: meters } });

// Power: double threshold days, all extra E done rowing.
const powerDT = (am: string, cooldown: string, pm: string[], zones: Zones) =>
  day({
    headline: 'Double Threshold Day',
    am: ["1) 15' Mobility -> 3k E warmup", am, cooldown],
    pm,
    zones,
  });
const power: BreakPlanWeek[] = [
  week(
    '2026-12-14',
    [
      eightsMon,
      eightsTue,
      off,
      steady(
        'E - 18k C2 Erg',
        [
          "1) E - 3 x 6k - 18-20spm - Damper at 1 - 70-74% of CP - r2'",
          'At least 1 interval feet out',
        ],
        18,
      ),
      powerDT(
        "2) D/C - 4 x 12' r2' - 88-92% of CP - 20-22spm",
        '3) E - 3k cool down',
        [
          '1) E - 3k warm up - 70-74% of CP',
          '2) C - 2x (9x 1:40\'on/:20" paddle) - 95-97% of CP - 24-28spm',
          '3) E 2k Cool Down - 70-74% of CP',
        ],
        { E: 11, D: 13.5, C: 8.5 },
      ),
      steady(
        'E - 18k C2 Erg',
        [
          "1) E - 3 x 6k - 18-20spm - Damper at 1 - 70-74% of CP - r2'",
          'At least 1 interval feet out',
        ],
        18,
      ),
    ],
    15.5,
    [
      'One strength session as outlined by Evan.',
      "60 minutes of additional E at 70–72% of CP, done on non-DT days, with all 60' done as rowing. This brings your total to approximately 129.5k.",
    ],
  ),
  week(
    '2026-12-21',
    [
      powerDT(
        "2) D/C - 5x10' r2' - 88-92% of CP - 20-22spm",
        '3) E - 2k cool down - 70-72% of CP',
        [
          '1) E - 3k warm up - 70-72% of CP w/ bursts',
          "2) C - 6 x 5' - r1' - 95-97% of CP - 24-28spm",
          '3) E - 3k Cool Down - 70-72% of CP',
        ],
        { E: 11, D: 14, C: 8.5 },
      ),
      day({
        headline: 'E - 16k Row/C2/RP3',
        am: [
          '2 x 8k, r3\' or 4 x 4k, r90"',
          '18-20spm, Damper at 1, 70-72% CP',
          'At least one interval feet out',
        ],
        pm: ['Strength'],
        zones: { E: 16 },
      }),
      powerDT(
        "2) D/C - 4 x 12' r2' - 88-92% of CP - 20-22spm",
        '3) E - 3k cool down',
        [
          '1) E - 3k warm up - 70-74% of CP w/ bursts',
          '2) C - 2x (10x 1:40\'on/:20" paddle) - 95-97% of CP - 24-28spm',
          '3) E 2k Cool Down - 70-74% of CP',
        ],
        { R: 1.5, E: 11, D: 13.5, C: 9.5 },
      ),
      steady(
        'E - 16k Row/C2/RP3',
        ['2 x 8k, r3\' or 4 x 4k, r90"', '18-20spm, Damper at 1, 70-72% CP'],
        16,
      ),
      off,
      fourMinutes('70-72%'),
    ],
    15.5,
    [
      'Two strength sessions as outlined by Evan.',
      "60 minutes of additional E at 70–72% of CP, on non-DT days, with all 60' done rowing. This brings your total to approximately 131.5k for the week.",
    ],
  ),
  week(
    '2026-12-28',
    [
      powerDT(
        "2) D/C - 5x10' r2' - 88-92% of CP - 20-22spm",
        '3) E - 2k cool down - 70-72% of CP',
        [
          '1) E - 3k warm up - 70-72% of CP w/bursts',
          "2) C - 5 x 6' - r1' - 95-97% of CP - 24-28spm",
          '3) E - 3k Cool Down - 70-72% of CP',
        ],
        { E: 11, D: 14, C: 8.5 },
      ),
      steady(
        'E - 18k C2/RP3',
        [
          '1) E - 3 x 6k - 18-20spm - 70-72% of CP',
          'Damper at 1',
          'At least one interval feet out',
        ],
        18,
      ),
      powerDT(
        "2) D/C - 3 x 15', r3' - 88-92% of CP, 20-22spm",
        '3) E - 3k cool down - 70-72% of CP',
        [
          '1) E - 3k warm up - 70-72% of CP w/bursts',
          '2) C - 2x (11x 1:40\'on/:20" paddle) - 95-97% of CP - 24-28spm',
          '3) E 2k Cool Down - 70-72% of CP',
        ],
        { R: 1.5, E: 11, D: 12.5, C: 10.5 },
      ),
      steady(
        'E - 18k C2 or Row',
        ["3 x 6k - r2' - 18-20spm - 70-72% of CP", 'Damper at 1', 'At least one interval feet out'],
        18,
      ),
      steady(
        'E - 15k C2 or Row',
        ["3 x 5k - r2' - 18-20spm - 70-72% of CP - Damper at 1", 'At least one interval feet out'],
        15,
      ),
      rehearsal('70-72%'),
    ],
    15.5,
    [
      'Two strength sessions as outlined by Evan.',
      "60 minutes of additional E at 70–72% of CP. Keep it easy so you come into Saturday's rehearsal fresh. This brings your total to approximately 150k for the week.",
    ],
  ),
];

// Balanced and Aerobic share their shape; Aerobic's E band is 72-74% and its D band 82-84%.
const fifteenK = (e: string) =>
  steady(
    'E - 15k C2 or Row',
    ["3 x 5k - r2' - 18-20spm", `${e} of CP - Damper at 1`, 'At least 1 interval feet out'],
    15,
  );
const eD18k = (e: string, d: string) =>
  day({
    headline: 'E/D - 18k C2 Erg',
    am: [
      `1) E - 6k - 18-20spm - Damper at 1 - ${e} of CP - r2'`,
      `2) D - 2 x 6k - r2' - 20spm - ${d} of CP - Normal Drag (125-130)`,
    ],
    zones: { E: 6, D: 12 },
  });
const twoKs = (e: string) =>
  day({
    headline: '5 x 2000m C2 Erg + 10k E',
    am: [
      '1) C - 5 x 2000m C2 Erg - r90" easy paddle',
      '22-28spm - 92-95% of CP',
      `2) E - 10k - 18-20 - ${e} of CP`,
      'Can include w/up in this volume',
    ],
    zones: { R: 1, E: 10, C: 10 },
  });
const twentyK = (e: string) =>
  steady('E - 20k Row/C2', ['2 x 10k, r3\' or 4 x 5k, r90"', `18-20spm, Damper at 1, ${e} CP`], 20);
const threeByFive = (total: number, warmup: number, e: string, d: string, feetOut: boolean) =>
  day({
    headline: `E/D - ${total}k C2/RP3`,
    am: [
      `1) E - ${warmup}k - 18-20spm - Damper at 1 - ${e}`,
      `2) D- 3 x 5k - r2' - 20spm - ${d} - Normal Drag`,
      ...(feetOut ? ['At least 1 interval feet out'] : []),
    ],
    zones: { E: warmup, D: 15 },
  });
const fourByTwelve = (e: string, cool: string) =>
  day({
    headline: "C - 4 x 12' C2/RP3",
    am: [
      `1) E - 3k w/up at ${e} of CP`,
      "2) C - 4 x 12', r2' - 92-95% of CP - 22-26spm",
      `3) E - 3k cool down at ${cool} of CP`,
    ],
    zones: { E: 6, C: 13.5 },
  });
const minuteForty = (e: string) =>
  day({
    headline: '2 x (1:40/:20 x 10) - C2',
    am: [
      `1) E - 4k w/up - ${e} of CP - Damper at 1 18-20spm`,
      "2) C - 2 x (1:40'/:20\" x 10), r3' - 95-97% of CP 24-28spm",
      '3) E - 4k Cool Down - 70% of CP',
    ],
    zones: { R: 1.5, E: 8, C: 9.5 },
  });
const extraE = (minutes: number, total: string, rowingMinutes: number, rowing: string) =>
  `${minutes} minutes of additional E volume. Completing an extra ${minutes} minutes will bring your total to approximately ${total} for the week. Ideally, all this volume would be completed as a blend of rowing and cross-training with at least ${rowingMinutes}' being rowing, ${rowing}.`;

const balanced: BreakPlanWeek[] = [
  week(
    '2026-12-14',
    [eightsMon, eightsTue, off, fifteenK('70-74%'), eD18k('70-74%', '80-84%'), twoKs('70-72%')],
    32,
    [
      'Two strength sessions as outlined by Evan.',
      extraE(120, '131k', 60, 'which would bring you to 115k of rowing'),
    ],
  ),
  week(
    '2026-12-21',
    [
      twentyK('70-74%'),
      threeByFive(20, 5, '70-72% of CP', '80-84%', false),
      fourByTwelve('70-74%', '70%'),
      twentyK('70-74%'),
      off,
      fourMinutes('70-74%'),
    ],
    50,
    [
      'Two strength sessions as outlined by Evan.',
      extraE(190, '144k', 120, 'which would bring you to 125.5k of rowing for the week'),
    ],
  ),
  week(
    '2026-12-28',
    [
      twentyK('70-74%'),
      threeByFive(18, 3, '70-74% of CP', '80-84%', false),
      minuteForty('70-74%'),
      steady('E - 18k C2 or Row', ["3 x 6k - r2' - 18-20spm - 70-74% of CP - Damper at 1"], 18),
      eD18k('70-74%', '80-84%'),
      rehearsal('70-74%'),
    ],
    46.5,
    [
      'Two strength sessions as outlined by Evan.',
      extraE(180, '154k', 120, 'this would bring your total rowing volume to 138.5k'),
    ],
  ),
];

const primers =
  "At least two (three would be good) strength sessions as outlined by Evan, each with 6 x 15\" max, r1:45' primers first. If you can't get primers in before lift, add to start of an E session.";
const sprintDay = day({
  headline: 'A/E - 22k C2/RP3',
  am: [
    '1) E - 3k warm up - 72-74% of CP w/ bursts to 2k pace',
    "2) A - 8 x 250m Max / 2' off - 36-40spm",
    '3) E - 16k - 2x8k, r2; or 4x4k, r90" - 18-20spm 72-74% of CP - Drag at 1 - 1 interval feet out',
  ],
  zones: { R: 1, E: 19, A: 2 },
});
const aerobic: BreakPlanWeek[] = [
  week(
    '2026-12-14',
    [eightsMon, eightsTue, off, fifteenK('72-74%'), eD18k('72-74%', '82-84%'), twoKs('72-74%')],
    31,
    [
      'One strength session as outlined by Evan.',
      extraE(120, '130k', 60, 'which would bring you to 119k of rowing'),
    ],
  ),
  week(
    '2026-12-21',
    [
      sprintDay,
      threeByFive(20, 5, '72-74%', '82-84%', true),
      fourByTwelve('72-74%', '72%'),
      twentyK('72-74%'),
      off,
      day({
        headline: "B - 8 x 2' C2",
        am: [
          '1) E - 3k w/up 72-74% of CP w/ bursts to 2k',
          "2) B - 8 x 2', r2' - 120-125% of CP - 32-36spm",
          '3) E - 3k - cool down at 72% of CP - damper to 1',
        ],
        zones: { R: 3, E: 6, B: 5 },
      }),
    ],
    49,
    [primers, extraE(190, '145k', 120, 'which would bring you to about 126k of rowing volume')],
  ),
  week(
    '2026-12-28',
    [
      sprintDay,
      threeByFive(18, 3, '72-74%', '82-84%', true),
      minuteForty('72-74%'),
      steady(
        'E - 18k C2 or Row',
        [
          "3 x 6k - r2' - 18-20spm - 72-74% of CP - Damper at 1 - At least 1 interval feet out",
          '6 x 15" bursts at 2k rate/split in last 6k',
        ],
        18,
      ),
      steady('E - 18k C2 Erg', ["1) E - 2 x 9k, r2' - 18-20spm - 72-74%", 'Damper at 1'], 18),
      rehearsal('72-74%'),
    ],
    46.5,
    [primers, extraE(180, '156k', 120, 'this would bring you to 140.5k of rowing')],
  ),
];

export const BREAK_PLAN: Record<BreakGroup, BreakGroupConfig> = {
  power: { label: 'Power', starts: BREAK_TRAINING_START, weeks: power },
  balanced: { label: 'Balanced', starts: BREAK_TRAINING_START, weeks: balanced },
  aerobic: { label: 'Aerobic', starts: BREAK_TRAINING_START, weeks: aerobic },
};

/** Coaches' group lists, by roster name (case-insensitive). Used until a rower picks a group. */
const ROSTER_GROUPS: Record<BreakGroup, string[]> = {
  power: [
    'Andrew Orio',
    'Gabe George',
    'Kalen Routley',
    'Marcus Albrecht',
    'Maxim Ericson',
    'Theo Herzog',
    'Tom Pakulis',
  ],
  balanced: [
    'Barron Celli',
    'Charlie Vachris',
    'Chris Muehl',
    'Danny Stephenson',
    'Dom Pucinelli',
    'Elliott Donovan-Davies',
    'Finn Lorgen',
    'George Petrow',
    'Jack Griffin',
    'John Piersma',
    'John Salvi',
    'Luke Smith',
    'Ody Tubidis',
    'Raph Hardwick-Skottowe',
    'Raph Skottowe',
    'Sandro Scalfi',
    'Tony Madigan',
    'Tyler Murphy',
    'Callen Berwick',
    'Cal Berwick',
  ],
  aerobic: [
    'Ferdi Hainlein',
    'Hylton Harvey',
    'Jack Frye',
    'Leopold Hainlein',
    'Philip Wolfensberger',
    'Thomas Kelley',
    'Thomas Kelly',
  ],
};
const BY_NAME = new Map(
  BREAK_GROUPS.flatMap((group) =>
    ROSTER_GROUPS[group].map((name) => [normalName(name), group] as const),
  ),
);
function normalName(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
export function rosterBreakGroup(name: string | null | undefined): BreakGroup | null {
  return name ? (BY_NAME.get(normalName(name)) ?? null) : null;
}

export function dayMeters(day: Pick<BreakPlanDay, 'zones'>): number {
  return Object.values(day.zones).reduce((sum, value) => sum + (value ?? 0), 0);
}
export function isOffDay(day: Pick<BreakPlanDay, 'zones'>): boolean {
  return dayMeters(day) === 0;
}
export function breakPlanWeek(group: BreakGroup, date: string): BreakPlanWeek | undefined {
  return BREAK_PLAN[group].weeks.find((w) => date >= w.start && date <= addDays(w.start, 6));
}
export function breakPlanDay(group: BreakGroup, date: string): BreakPlanDay | undefined {
  return breakPlanWeek(group, date)?.days.find((d) => d.date === date);
}
/** Title a plan workout is logged with; also how the app recognises it was logged. */
export function breakPlanTitle(group: BreakGroup, day: Pick<BreakPlanDay, 'headline'>) {
  return `${BREAK_PLAN[group].label} plan · ${day.headline}`;
}
