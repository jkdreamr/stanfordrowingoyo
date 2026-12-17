import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { weekStart } from '../../../shared/dates';
import { equivalentMeters, ZONES } from '../../../shared/math';
import { breakMeters } from '../../../shared/breakTraining';
import type { Config, GroupKey, Modality, Preset, User } from '../../../shared/types';
import { breakActivityFor, isTimedActivity } from '../lib/logForm';
import { useConfig, useMe, usePlan, useExamplePlan } from '../lib/queries';
import {
  formatEMeters,
  formatMeters,
  formatSplit,
  parseSplit,
  parseTimeInput,
} from '../lib/format';
import {
  Button,
  Card,
  EmptyState,
  NumberField,
  PageHeader,
  SegmentedControl,
  Tabs,
  TextField,
  ZoneChip,
} from '../components/ui';
import { LoadState } from '../components/shell/LoadState';
import { PlanWeek } from '../components/plan/PlanWeek';
import { MyFortnight } from '../components/plan/MyFortnight';
import { BreakPlan } from '../components/plan/BreakPlan';
import { scheduleWeek, scheduleWeeks } from '../components/plan/schedule';
import { WeekStepper } from '../components/plan/WeekStepper';
import { formulaFactor, targetDistance, zonePace } from './plan/calculator';
const GROUPS = [
  { value: 'frosh', label: 'Frosh' },
  { value: 'normal', label: 'Normal' },
  { value: 'u23', label: 'U23' },
] as const;
const MODES = [
  { value: 'erg', label: 'Erg' },
  { value: 'bike', label: 'Bike' },
  { value: 'run', label: 'Run' },
] as const;
const NAMES = {
  break: 'Break Plan',
  schedule: 'Schedule',
  mine: 'My Fortnight',
  guidance: 'Guide',
  menu: 'Workouts',
  calculator: 'Calculator',
  example: 'Example Fortnight',
};
type TabKey = keyof typeof NAMES;
export default function Plan() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const config = useConfig();
  const me = useMe();
  // The Break Plan tab exists only while the team logs break training, and leads there.
  const breakMode = config.data?.training_mode === 'break';
  const keys = (Object.keys(NAMES) as TabKey[]).filter(
    (key) => key !== 'break' || breakMode || (!config.data && requested === 'break'),
  );
  const tab: TabKey =
    requested && keys.includes(requested as TabKey)
      ? (requested as TabKey)
      : breakMode
        ? 'break'
        : 'schedule';
  const changeTab = (value: TabKey) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', value);
        return next;
      },
      { replace: true },
    );
  useEffect(() => {
    if (requested !== null && requested !== tab)
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set('tab', tab);
          return next;
        },
        { replace: true },
      );
  }, [requested, tab, setParams]);
  return (
    <div className="[&_.ui-tabs]:mx-4 [&_.ui-tabs_button]:shrink-0 max-sm:[&_.ui-tabs]:gap-2 max-sm:[&_.ui-tabs_button]:text-caption">
      <PageHeader title="Plan" />
      <Tabs
        label="Plan"
        value={tab}
        onChange={changeTab}
        tabs={keys.map((value) => ({
          value,
          label: NAMES[value],
          content:
            value !== tab ? null : !config.data || !me.data ? (
              <LoadState
                error={config.isError || me.isError}
                retry={() => {
                  void config.refetch();
                  void me.refetch();
                }}
              />
            ) : value === 'break' ? (
              <BreakPlan config={config.data} />
            ) : value === 'schedule' ? (
              <Schedule today={config.data.today} />
            ) : value === 'mine' ? (
              <MyFortnight config={config.data} group={me.data.group_key} />
            ) : value === 'guidance' ? (
              <Guidance config={config.data} group={me.data.group_key} />
            ) : value === 'menu' ? (
              <WorkoutMenu config={config.data} />
            ) : value === 'example' ? (
              <ExampleFortnight initialGroup={me.data.group_key} />
            ) : (
              <Calculator config={config.data} user={me.data} />
            ),
        }))}
      />
    </div>
  );
}
function NoItems({ title }: { title: string }) {
  return (
    <EmptyState
      icon={<CalendarDays size={20} strokeWidth={1.75} />}
      title={title}
      action={<Button to="/log">Log Workout</Button>}
    />
  );
}
function Schedule({ today }: { today: string }) {
  const [week, setWeek] = useState(() => weekStart(today));
  const plan = usePlan({ week });
  return (
    <div className="screen-stack">
      <WeekStepper week={week} today={today} onChange={setWeek} />
      {!plan.data ? (
        <LoadState error={plan.isError} retry={() => void plan.refetch()} />
      ) : !plan.data.slots.length ? (
        <EmptyState
          icon={<CalendarDays size={20} strokeWidth={1.75} />}
          title="Coming Soon"
          body="This week's schedule hasn't been posted yet."
        />
      ) : (
        <PlanWeek week={scheduleWeek(plan.data)} today={today} showHeading={false} />
      )}
    </div>
  );
}
function ExampleFortnight({ initialGroup }: { initialGroup: GroupKey }) {
  const [group, setGroup] = useState(initialGroup);
  const plan = useExamplePlan({ group });
  return (
    <div className="screen-stack">
      <h2 className="text-title3">Example Fortnight</h2>
      <SegmentedControl label="Group" value={group} onChange={setGroup} options={GROUPS} />
      {!plan.data ? (
        <LoadState error={plan.isError} retry={() => void plan.refetch()} />
      ) : !plan.data.slots.length ? (
        <NoItems title="No Schedule Yet" />
      ) : (
        scheduleWeeks(plan.data).map((week) => <PlanWeek key={week.week} week={week} />)
      )}
    </div>
  );
}
function Guidance({ config, group }: { config: Config; group: GroupKey }) {
  const rows = [
    ['D Erg Session', 'D 6k +10 ± 2.5', '1x', '20k+'],
    ['Running', 'D', '2x', '7.5k+'],
    ['Lifting with Evan*', '–', '2x', '10k total'],
  ];
  return (
    <div className="screen-stack">
      <section>
        <h2 className="mb-4 text-title3">Fortnight Workouts</h2>
        <div className="space-y-3">
          {rows.map(([session, splits, frequency, load]) => (
            <Card key={session}>
              <h3 className="text-headline">{session}</h3>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-footnote tabular-nums">
                {[
                  ['Splits', splits],
                  ['Frequency', frequency],
                  ['Load', load],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-muted">{label}</dt>
                    <dd className="mt-1">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ))}
        </div>
        <p className="mt-4 text-footnote text-muted">* Discuss extra lifts with a coach.</p>
      </section>
      <section>
        <h2 className="mb-4 text-title3">Weekly Targets</h2>
        <div className="space-y-3">
          {GROUPS.map(({ value, label }) => (
            <Card key={value} className={group === value ? 'bg-selected' : ''}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-headline">{label}</h3>
                <p className="text-subhead tabular-nums">
                  {formatEMeters(config.group_targets[value])}
                </p>
              </div>
              {group === value && <p className="mt-2 text-footnote text-accent-ink">Your Group</p>}
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
/** What a preset is worth on the form it opens: OYO zones, or the break activity it maps to. */
function presetSummary(p: Preset, config: Config) {
  if (p.distance_m === null)
    return config.training_mode === 'break'
      ? 'Enter Your Session'
      : 'Enter Meters ' + formulaFactor(p.modality, p.zone, config);
  if (config.training_mode !== 'break')
    return (
      formatMeters(p.distance_m) +
      ' · ' +
      formatEMeters(
        equivalentMeters(
          p.distance_m,
          p.modality,
          p.zone,
          config.mode_factors,
          config.zone_factors,
        ),
      )
    );
  const activity = breakActivityFor(p.modality);
  // Timed break activities score on the minutes the rower enters.
  return isTimedActivity(activity)
    ? formatMeters(p.distance_m)
    : formatMeters(p.distance_m) +
        ' · ' +
        formatEMeters(breakMeters(activity, p.distance_m, null, config.break_factors));
}
function WorkoutMenu({ config }: { config: Config }) {
  const [mode, setMode] = useState<Modality>('erg');
  const presets = config.presets
    .filter((p) => p.active && p.modality === mode)
    .sort((a, b) => a.sort - b.sort);
  return (
    <div className="screen-stack">
      <h2 className="text-title3">Workout Menu</h2>
      <SegmentedControl label="Modality" value={mode} onChange={setMode} options={MODES} />
      {!presets.length ? (
        <NoItems title="No Workouts Yet" />
      ) : (
        ZONES.map((zone) => {
          const rows = presets.filter((p) => p.zone === zone);
          return (
            rows.length > 0 && (
              <section key={zone}>
                <h3 className="mb-3">
                  <ZoneChip zone={zone} />
                </h3>
                <Card>
                  <div className="divide-y divide-divider">
                    {rows.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <h4 className="break-words text-subhead font-semibold">{p.name}</h4>
                          <p className="mt-1 text-footnote tabular-nums text-muted">
                            {presetSummary(p, config)}
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          to={'/log?preset=' + encodeURIComponent(p.id)}
                          className="shrink-0"
                        >
                          Log This
                        </Button>
                      </div>
                    ))}
                  </div>
                </Card>
              </section>
            )
          );
        })
      )}
    </div>
  );
}
function Calculator({ config, user }: { config: Config; user: User }) {
  const [six, setSix] = useState(
    user.best6k_split_s === null ? '' : formatSplit(user.best6k_split_s),
  );
  const [two, setTwo] = useState(
    user.best2k_split_s === null ? '' : formatSplit(user.best2k_split_s),
  );
  const [target, setTarget] = useState('10');
  const valid = target.trim() !== '' && Number.isFinite(Number(target)) && Number(target) > 0;
  return (
    <div className="screen-stack">
      <h2 className="text-title3">Pace &amp; Distance Calculator</h2>
      <section>
        <h3 className="mb-4 text-title3">Pace</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            { label: 'Best 6k Split', value: six, set: setSix },
            { label: 'Best 2k Split', value: two, set: setTwo },
          ].map(({ label, value, set }) => (
            <TextField
              key={label}
              label={label}
              placeholder="1:45.0"
              inputMode="decimal"
              value={value}
              onChange={(e) => set(e.target.value)}
              onBlur={() => set(parseTimeInput(value, 'split')?.text ?? value)}
              hint="Type 145 or 145.0 for 1:45 or 1:45.0"
              error={
                value.trim() && parseSplit(value) === null ? 'Enter a split like 1:45.0' : undefined
              }
            />
          ))}
        </div>
        <Card className="mt-4">
          <dl className="divide-y divide-divider">
            {ZONES.map((zone) => (
              <div
                key={zone}
                className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <dt>
                  <ZoneChip zone={zone} />
                </dt>
                <dd className="text-subhead tabular-nums">
                  {zonePace(zone, parseSplit(six), parseSplit(two))}
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </section>
      <section>
        <h3 className="mb-4 text-title3">Distance</h3>
        <NumberField
          label="Target E-km"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          error={!valid ? 'Enter a positive target in E-km' : undefined}
        />
        <Card className="mt-4">
          <table className="w-full table-fixed text-right text-footnote tabular-nums">
            <caption className="sr-only">
              Physical distance in kilometers for your equivalent target
            </caption>
            <thead>
              <tr>
                <th className="pb-3 text-left font-semibold">Zone</th>
                {MODES.map((m) => (
                  <th key={m.value} className="pb-3 font-semibold">
                    {m.label}
                    <span className="block font-normal text-muted">km</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ZONES.map((zone) => (
                <tr key={zone} className="border-t border-divider">
                  <th className="py-3 text-left">
                    <ZoneChip zone={zone} />
                  </th>
                  {MODES.map((m) => (
                    <td key={m.value} className="py-3">
                      {valid
                        ? targetDistance(Number(target), m.value, zone, config).replace(' km', '')
                        : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
