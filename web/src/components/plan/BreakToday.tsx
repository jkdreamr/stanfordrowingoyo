import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck } from 'lucide-react';
import { addDays, weekStart } from '../../../../shared/dates';
import {
  BREAK_PLAN,
  BREAK_PLAN_END,
  breakPlanDay,
  breakPlanWeek,
  dayMeters,
  isOffDay,
} from '../../../../shared/breakPlan';
import type { BreakGroup, Config, WeekStats } from '../../../../shared/types';
import { useBreakGroup, useWeekStats } from '../../lib/queries';
import {
  breakDayLink,
  catchUpDays,
  CATCH_UP_DAYS,
  loggedEntry,
  nextWorkingDay,
  otherRowing,
  thousands,
} from '../../lib/breakPlan';
import { formatNumber, formatShortDate } from '../../lib/format';
import { Button, Card, Disclosure, ListGroup, ListRow } from '../ui';
import { BreakGroupPicker, BreakSessions, BreakZones } from './BreakPlanParts';

/** Home's break training card: today's session for the rower's group, one tap to log it. */
export function BreakToday({ config, week }: { config: Config; week: WeekStats }) {
  const query = useBreakGroup();
  const today = config.today;
  // The catch-up window reaches into last week from Monday to Saturday.
  const reachesBack = weekStart(addDays(today, -CATCH_UP_DAYS)) !== config.current_week_start;
  const previous = useWeekStats(
    { week: addDays(config.current_week_start, -7) },
    reachesBack && !!query.data?.group,
  );
  if (query.isError)
    return (
      <Card className="break-today">
        <h2 className="text-headline">Today’s Workout</h2>
        <div role="alert" className="mt-2">
          <p className="text-subhead text-muted">Could Not Load Your Break Group</p>
          <Button variant="plain" onClick={() => void query.refetch()}>
            Try Again
          </Button>
        </div>
      </Card>
    );
  if (!query.data) return null;
  const choice = query.data;
  if (!choice.group)
    return (
      <Card className="break-today">
        <h2 className="text-headline">Today’s Workout</h2>
        <p className="mb-3 mt-1 text-subhead text-muted">
          Pick your break group to see the coaches’ plan for each day.
        </p>
        <BreakGroupPicker choice={choice} />
      </Card>
    );
  const entries = [...week.entries, ...(previous.data?.entries ?? [])];
  return <Today group={choice.group} today={today} entries={entries} />;
}

function Today({
  group,
  today,
  entries,
}: {
  group: BreakGroup;
  today: string;
  entries: WeekStats['entries'];
}) {
  const [extrasOpen, setExtrasOpen] = useState(false);
  const day = breakPlanDay(group, today);
  const planWeek = breakPlanWeek(group, today);
  const logged = day && !isOffDay(day) ? loggedEntry(entries, group, day) : undefined;
  const rowing = day && !isOffDay(day) && !logged ? otherRowing(entries, group, day) : [];
  const catchUp = catchUpDays(group, today, entries);
  const next = day ? nextWorkingDay(group, today) : undefined;
  const label = BREAK_PLAN[group].label;
  if (!day && !catchUp.length) return null;
  return (
    <Card className="break-today">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-headline">{day ? 'Today’s Workout' : 'Break Plan'}</h2>
        <Link
          to="/plan?tab=break"
          className="inline-flex min-h-11 items-center text-subhead text-muted"
          aria-label={`${label} Group, change group`}
        >
          {label} Group ·&nbsp;<span className="text-accent-ink">Change</span>
        </Link>
      </div>
      {day &&
        (isOffDay(day) ? (
          <div className="mt-1">
            <p className="text-title3">Off Today</p>
            {next && (
              <p className="mt-1 text-subhead text-muted">
                Next: {formatShortDate(next.date)} · {next.headline}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-1">
            <p className="text-title3">{day.headline}</p>
            <BreakZones day={day} />
            <BreakSessions day={day} />
            {logged ? (
              <ListGroup>
                <ListRow
                  to={`/entries/${logged.id}`}
                  leading={<CircleCheck size={20} className="text-accent-ink" aria-hidden />}
                  title="Logged"
                  subtitle={`${formatNumber(logged.equiv_m)} E-meters`}
                />
              </ListGroup>
            ) : (
              <>
                {rowing.length > 0 && (
                  <p className="mb-3 text-footnote text-muted">
                    You’ve already logged{' '}
                    {formatNumber(rowing.reduce((sum, e) => sum + e.distance_m, 0))} m of rowing
                    today. Only tap I Did It if that was a different session.
                  </p>
                )}
                <Button
                  to={breakDayLink(day.date)}
                  fullWidth
                  size="lg"
                  variant={rowing.length ? 'secondary' : 'primary'}
                >
                  I Did It
                </Button>
              </>
            )}
          </div>
        ))}
      {catchUp.length > 0 && (
        <div className="mt-4">
          <ListGroup header="Not Logged Yet">
            {catchUp.map((d) => (
              <ListRow
                key={d.date}
                to={breakDayLink(d.date)}
                title={d.headline}
                subtitle={`${formatShortDate(d.date)} · ${thousands(dayMeters(d))}`}
              />
            ))}
          </ListGroup>
        </div>
      )}
      {day && planWeek && planWeek.notes.length > 0 && (
        <div className="mt-2">
          <Disclosure title="Also This Week" open={extrasOpen} onChange={setExtrasOpen}>
            <ul className="break-notes">
              {planWeek.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            <p className="mt-2 text-footnote text-muted">
              Log strength and extra E with Lift, Erg, Row, Bike or Run.
            </p>
          </Disclosure>
        </div>
      )}
      {!day && today > BREAK_PLAN_END && (
        <p className="mt-2 text-footnote text-muted">The winter break block has ended.</p>
      )}
    </Card>
  );
}
