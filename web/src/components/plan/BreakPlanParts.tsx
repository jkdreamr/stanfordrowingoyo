import { useState } from 'react';
import { BREAK_GROUPS, BREAK_PLAN, dayMeters } from '../../../../shared/breakPlan';
import type { BreakPlanDay } from '../../../../shared/breakPlan';
import type { BreakGroup, BreakGroupChoice } from '../../../../shared/types';
import { useSetBreakGroup } from '../../lib/queries';
import { thousands, zoneMeters } from '../../lib/breakPlan';
import { formatNumber } from '../../lib/format';
import { authError } from '../../lib/auth';
import { ListGroup, ListRow, SegmentedControl, ZoneChip } from '../ui';

/** Zone chips with planned meters, then the day total. */
export function BreakZones({ day }: { day: BreakPlanDay }) {
  return (
    <div className="break-zones" aria-label={`${formatNumber(dayMeters(day))} meters planned`}>
      {zoneMeters(day).map(({ zone, meters }) => (
        <span key={zone} className="break-zone">
          <ZoneChip zone={zone} />
          <span className="tabular-nums">{thousands(meters)}</span>
        </span>
      ))}
      <span className="break-zone-total tabular-nums">{formatNumber(dayMeters(day))} m</span>
    </div>
  );
}
/** The coaches' session text, labelled AM / PM on double days. */
export function BreakSessions({ day }: { day: BreakPlanDay }) {
  return (
    <div className="break-sessions">
      {day.sessions.map((session) => (
        <div key={session.slot}>
          {day.sessions.length > 1 && <p className="break-slot">{session.slot}</p>}
          {session.lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      ))}
    </div>
  );
}
const OPTIONS = BREAK_GROUPS.map((value) => ({ value, label: BREAK_PLAN[value].label }));
/** Rows to pick a group when none is known; a segmented control to change it otherwise. */
export function BreakGroupPicker({ choice }: { choice: BreakGroupChoice }) {
  const save = useSetBreakGroup();
  const [error, setError] = useState<string>();
  const pick = (group: BreakGroup) => {
    if (save.isPending || group === choice.group) return;
    setError(undefined);
    save.mutate({ body: { group } }, { onError: (e) => setError(authError(e)) });
  };
  const pending = save.isPending ? save.variables?.body?.group : undefined;
  return (
    <div>
      {choice.group ? (
        <SegmentedControl
          label="Break Group"
          value={pending ?? choice.group}
          onChange={pick}
          options={OPTIONS}
        />
      ) : (
        <ListGroup header="Which group are you in?">
          {OPTIONS.map((o) => (
            <ListRow
              key={o.value}
              title={o.label}
              onClick={() => pick(o.value)}
              disabled={save.isPending}
              chevron
            />
          ))}
        </ListGroup>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-footnote text-danger">
          {error}
        </p>
      ) : (
        choice.group && (
          <p className="mt-2 text-footnote text-muted">
            {choice.source === 'roster'
              ? 'From the coaches’ list. Change it if yours is different.'
              : 'You picked this group.'}
          </p>
        )
      )}
    </div>
  );
}
