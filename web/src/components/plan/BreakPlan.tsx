import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck } from 'lucide-react';
import { BREAK_PLAN, isOffDay } from '../../../../shared/breakPlan';
import type { BreakGroup, Config } from '../../../../shared/types';
import { useBreakGroup, useWeekStats } from '../../lib/queries';
import { breakDayLink, loggedEntry, otherRowing, thousands } from '../../lib/breakPlan';
import { formatNumber, formatShortDate } from '../../lib/format';
import { Button, Card, SegmentedControl } from '../ui';
import { LoadState } from '../shell/LoadState';
import { BreakGroupPicker, BreakSessions, BreakZones } from './BreakPlanParts';

/** Plan › Break Plan: the group picker and the whole three-week schedule. */
export function BreakPlan({ config }: { config: Config }) {
  const query = useBreakGroup();
  if (!query.data) return <LoadState error={query.isError} retry={() => void query.refetch()} />;
  const choice = query.data;
  return (
    <div className="screen-stack">
      <section>
        <h2 className="mb-3 text-headline">Your Group</h2>
        <BreakGroupPicker choice={choice} />
      </section>
      {choice.group && <Schedule key={choice.group} group={choice.group} today={config.today} />}
    </div>
  );
}

function Schedule({ group, today }: { group: BreakGroup; today: string }) {
  const weeks = BREAK_PLAN[group].weeks;
  const current =
    weeks.find((w) => today >= w.start && today <= w.days[6].date)?.start ??
    (today < weeks[0].start ? weeks[0].start : weeks.at(-1)!.start);
  const [start, setStart] = useState(current);
  const week = weeks.find((w) => w.start === start)!;
  const stats = useWeekStats({ week: start }, week.start <= today);
  const entries = stats.data?.entries ?? [];
  return (
    <>
      <section>
        <SegmentedControl
          label="Week"
          value={start}
          onChange={setStart}
          options={weeks.map((w) => ({
            value: w.start,
            label: formatShortDate(w.start).replace(/^\w+, /, ''),
          }))}
        />
        <p className="mt-2 text-footnote text-muted tabular-nums">
          {thousands(week.total_m)} planned, including {thousands(week.extra_e_m)} extra E
        </p>
      </section>
      <Card>
        {week.days.map((day) => {
          const off = isOffDay(day);
          const logged = off ? undefined : loggedEntry(entries, group, day);
          const rowing = off || logged ? [] : otherRowing(entries, group, day);
          return (
            <article
              key={day.date}
              className={`break-day ${off ? 'break-day-off' : ''}`}
              aria-current={day.date === today ? 'date' : undefined}
            >
              <p className="text-footnote text-muted">
                {day.date === today ? 'Today · ' : ''}
                {formatShortDate(day.date)}
              </p>
              <h3 className="mt-1 text-headline">{off ? 'Off' : day.headline}</h3>
              {!off && (
                <>
                  <BreakZones day={day} />
                  <BreakSessions day={day} />
                  {logged ? (
                    <Link
                      to={`/entries/${logged.id}`}
                      className="inline-flex min-h-11 items-center gap-2 text-subhead"
                    >
                      <CircleCheck size={18} className="text-accent-ink" aria-hidden />
                      Logged
                    </Link>
                  ) : (
                    day.date <= today && (
                      <>
                        {rowing.length > 0 && (
                          <p className="mb-2 text-footnote text-muted">
                            {formatNumber(rowing.reduce((sum, e) => sum + e.distance_m, 0))} m of
                            rowing already logged this day.
                          </p>
                        )}
                        <Button to={breakDayLink(day.date)} variant="secondary" size="sm">
                          {day.date === today ? 'I Did It' : 'Log This Day'}
                        </Button>
                      </>
                    )
                  )}
                </>
              )}
            </article>
          );
        })}
      </Card>
      <Card>
        <h2 className="mb-3 text-headline">Also This Week</h2>
        <ul className="break-notes">
          {week.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
        <p className="mt-3 text-footnote text-muted">
          Log strength and extra E with Lift, Erg, Row, Bike or Run.
        </p>
      </Card>
    </>
  );
}
