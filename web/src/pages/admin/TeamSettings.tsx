import { useState } from 'react';
import type { Settings } from '../../../../shared/types';
import { ZONES } from '../../../../shared/math';
import { BREAK_ACTIVITIES, BREAK_ACTIVITY_CONFIG } from '../../../../shared/breakTraining';
import {
  Button,
  ConfirmSheet,
  ListGroup,
  NumberField,
  PageHeader,
  SegmentedControl,
  Select,
  useToast,
} from '../../components/ui';
import { LoadState } from '../../components/shell/LoadState';
import { useRecalculate, useSettings, useUpdateSettings } from '../../lib/queries';
import { useUnsavedChanges } from '../../lib/useUnsavedChanges';
import { formatNumber } from '../../lib/format';
import { groups, groupLabels } from './rosterData';
import { breakFactorError, factorError, paceError, seasonError, targetError } from './operations';
import { generateJoinCode } from './joinCode';

export default function TeamSettings() {
  const query = useSettings();
  return (
    <>
      <PageHeader title="Team Settings" back="/admin" />
      {query.data ? (
        <SettingsForm key={JSON.stringify(query.data)} settings={query.data} />
      ) : (
        <LoadState error={query.isError} retry={() => void query.refetch()} />
      )}
    </>
  );
}
function SettingsForm({ settings }: { settings: Settings }) {
  const strings = (values: Record<string, number>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]));
  const [zones, setZones] = useState(() => strings(settings.zone_factors));
  const [modes, setModes] = useState(() => strings(settings.mode_factors));
  const [targets, setTargets] = useState(() => strings(settings.group_targets));
  const [mode, setMode] = useState(settings.training_mode);
  const [breakFactors, setBreakFactors] = useState(() => strings(settings.break_factors));
  const [breakTargets, setBreakTargets] = useState(() => strings(settings.break_group_targets));
  const [season, setSeason] = useState(settings.season_start);
  const [pace, setPace] = useState(String(settings.berkeley_pace_percent));
  const snapshot = JSON.stringify({
    zones,
    modes,
    targets,
    season,
    pace,
    mode,
    breakFactors,
    breakTargets,
  });
  const [saved, setSaved] = useState(snapshot);
  const [confirm, setConfirm] = useState<'code' | 'recalculate' | 'mode'>();
  const [result, setResult] = useState<number>();
  const update = useUpdateSettings();
  const recalculate = useRecalculate();
  const { show } = useToast();
  const toast = (title: string, tone: 'default' | 'error' = 'default') => show({ title, tone });
  const numeric = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)]));
  const body = {
    zone_factors: numeric(zones) as Settings['zone_factors'],
    mode_factors: numeric(modes) as Settings['mode_factors'],
    group_targets: numeric(targets) as Settings['group_targets'],
    training_mode: mode,
    break_factors: numeric(breakFactors) as Settings['break_factors'],
    break_group_targets: numeric(breakTargets) as Settings['break_group_targets'],
    season_start: season,
    berkeley_pace_percent: Number(pace),
  };
  const switching = mode !== settings.training_mode;
  const dirty = snapshot !== saved;
  const { blocker } = useUnsavedChanges(dirty);
  const invalid =
    [...Object.values(zones), ...Object.values(modes)].some((value) => factorError(value)) ||
    [...Object.values(targets), ...Object.values(breakTargets)].some((value) =>
      targetError(value),
    ) ||
    Object.values(breakFactors).some((value) => breakFactorError(value)) ||
    !!seasonError(season) ||
    !!paceError(pace);
  const busy = update.isPending || recalculate.isPending;
  async function save() {
    try {
      await update.mutateAsync({ body });
      setSaved(snapshot);
      toast('Team settings saved');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save team settings', 'error');
    }
  }
  async function run() {
    try {
      if (confirm === 'mode') {
        setConfirm(undefined);
        await save();
        return;
      }
      if (confirm === 'code') {
        await update.mutateAsync({
          body: { team_code: generateJoinCode() },
        });
        toast('Join code regenerated');
      } else {
        const value = await recalculate.mutateAsync({});
        setResult(value.updated);
        toast(`Updated ${formatNumber(value.updated)} entries`);
      }
      setConfirm(undefined);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not complete this action', 'error');
    }
  }
  return (
    <div className="screen-stack">
      <ListGroup header="Join Code">
        <div className="space-y-3 p-4">
          <p aria-label="Team Join Code" className="select-all break-all text-title1 font-semibold">
            {settings.team_code}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              onClick={() =>
                void navigator.clipboard.writeText(settings.team_code).then(
                  () => toast('Join code copied'),
                  () =>
                    toast('Could not copy. Select the join code and copy it manually.', 'error'),
                )
              }
            >
              Copy Code
            </Button>
            <Button variant="plain" disabled={dirty || busy} onClick={() => setConfirm('code')}>
              Regenerate
            </Button>
          </div>
        </div>
      </ListGroup>
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (invalid) return;
          if (switching) setConfirm('mode');
          else void save();
        }}
      >
        <fieldset disabled={busy} className="space-y-6">
          <ListGroup
            header="Training"
            footer={
              mode === 'break'
                ? 'Break Training: rowers log all their training (erg, row, lift, run and more) toward the break targets below.'
                : 'OYO: rowers log extra erg, bike and run sessions by zone toward the OYO targets below.'
            }
          >
            <div className="p-4">
              <SegmentedControl
                label="Training Mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'oyo', label: 'OYO' },
                  { value: 'break', label: 'Break Training' },
                ]}
              />
            </div>
          </ListGroup>
          {mode === 'break' ? (
            <>
              <ListGroup
                header="Break Activity Factors"
                footer="E-meters earned per meter or per minute. 0.01–1000. Applies to new entries; recalculate to update existing entries."
              >
                {BREAK_ACTIVITIES.map((activity) => (
                  <div
                    className="border-b border-divider p-4 last:border-0 [&_.ui-field]:grid [&_.ui-field]:grid-cols-2 [&_.ui-field]:items-center [&_.ui-field>div]:col-start-2"
                    key={activity}
                  >
                    <NumberField
                      label={BREAK_ACTIVITY_CONFIG[activity].label}
                      suffix={BREAK_ACTIVITY_CONFIG[activity].basis === 'minutes' ? '/min' : '/m'}
                      value={breakFactors[activity]}
                      error={breakFactorError(breakFactors[activity])}
                      onChange={(e) =>
                        setBreakFactors({ ...breakFactors, [activity]: e.target.value })
                      }
                    />
                  </div>
                ))}
              </ListGroup>
              <ListGroup
                header="Break Weekly Targets"
                footer="1,000–1,000,000 whole E-meters. Applies from this week while Break Training is on."
              >
                {groups.map((group) => (
                  <div className="p-4" key={group}>
                    <NumberField
                      label={groupLabels[group]}
                      suffix="m"
                      value={breakTargets[group]}
                      error={targetError(breakTargets[group])}
                      onChange={(e) =>
                        setBreakTargets({ ...breakTargets, [group]: e.target.value })
                      }
                    />
                  </div>
                ))}
              </ListGroup>
            </>
          ) : (
            <>
              <ListGroup
                header="Zone Factors"
                footer="0.01–100. Applies to new entries; recalculate to update existing entries."
              >
                {ZONES.map((zone) => (
                  <div
                    className="border-b border-divider p-4 last:border-0 [&_.ui-field]:grid [&_.ui-field]:grid-cols-2 [&_.ui-field]:items-center [&_.ui-field>div]:col-start-2"
                    key={zone}
                  >
                    <NumberField
                      label={`Zone ${zone}`}
                      value={zones[zone]}
                      error={factorError(zones[zone])}
                      onChange={(e) => setZones({ ...zones, [zone]: e.target.value })}
                    />
                  </div>
                ))}
              </ListGroup>
              <ListGroup header="Mode Factors">
                {(['erg', 'bike', 'run'] as const).map((mode) => (
                  <div
                    className="border-b border-divider p-4 last:border-0 [&_.ui-field]:grid [&_.ui-field]:grid-cols-2 [&_.ui-field]:items-center [&_.ui-field>div]:col-start-2"
                    key={mode}
                  >
                    <NumberField
                      label={{ erg: 'Erg', bike: 'Bike', run: 'Run' }[mode]}
                      value={modes[mode]}
                      error={factorError(modes[mode])}
                      onChange={(e) => setModes({ ...modes, [mode]: e.target.value })}
                    />
                  </div>
                ))}
              </ListGroup>
              <ListGroup
                header="OYO Weekly Targets"
                footer="1,000–1,000,000 whole E-meters. Applies from this week; personal targets stay."
              >
                {groups.map((group) => (
                  <div className="p-4" key={group}>
                    <NumberField
                      label={groupLabels[group]}
                      suffix="m"
                      value={targets[group]}
                      error={targetError(targets[group])}
                      onChange={(e) => setTargets({ ...targets, [group]: e.target.value })}
                    />
                  </div>
                ))}
              </ListGroup>
            </>
          )}
          <ListGroup header="Berkeley Pace" footer="50–150% of summed rower targets.">
            <div className="p-4">
              <NumberField
                label="Pace"
                suffix="%"
                value={pace}
                error={paceError(pace)}
                onChange={(e) => setPace(e.target.value)}
              />
            </div>
          </ListGroup>
          <ListGroup header="Season Start">
            <div className="space-y-2 p-4">
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Month"
                  value={season.slice(0, 2)}
                  onChange={(e) => setSeason(`${e.target.value}-${season.slice(3)}`)}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={String(i + 1).padStart(2, '0')}>
                      {new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(
                        new Date(Date.UTC(2000, i, 1)),
                      )}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Day"
                  value={season.slice(3)}
                  onChange={(e) => setSeason(`${season.slice(0, 2)}-${e.target.value}`)}
                >
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i} value={String(i + 1).padStart(2, '0')}>
                      {formatNumber(i + 1)}
                    </option>
                  ))}
                </Select>
              </div>
              {seasonError(season) && (
                <p role="alert" className="text-subhead text-danger">
                  {seasonError(season)}
                </p>
              )}
            </div>
          </ListGroup>
          <Button
            type="submit"
            fullWidth
            disabled={!dirty || invalid || busy}
            loading={update.isPending}
          >
            Save Settings
          </Button>
        </fieldset>
      </form>
      <ListGroup
        header="Existing Entries"
        footer="Recalculate using saved factors. Dates, distances and targets stay."
      >
        <div className="space-y-3 p-4">
          <Button
            variant="secondary"
            disabled={dirty || busy}
            onClick={() => setConfirm('recalculate')}
          >
            Recalculate All Entries
          </Button>
          {dirty && <p className="text-subhead text-muted">Save or discard changes first.</p>}
          {result !== undefined && (
            <p role="status" className="text-callout">
              Updated {formatNumber(result)} entries
            </p>
          )}
        </div>
      </ListGroup>
      <ConfirmSheet
        open={!!confirm}
        onClose={() => setConfirm(undefined)}
        onConfirm={() => void run()}
        loading={busy}
        title={
          confirm === 'mode'
            ? mode === 'break'
              ? 'Switch to Break Training?'
              : 'Switch to OYO?'
            : confirm === 'code'
              ? 'Regenerate Join Code?'
              : 'Recalculate All Entries?'
        }
        body={
          confirm === 'mode'
            ? `Rowers will log ${mode === 'break' ? 'break training' : 'OYO sessions'} from now on. This week’s targets change to the ${mode === 'break' ? 'break' : 'OYO'} group targets and personal targets reset. Logged sessions stay.`
            : confirm === 'code'
              ? 'The old join code will stop working immediately. Share the new code with teammates who have not joined yet.'
              : 'Apply the saved factors to every existing entry. This changes training totals and cannot be undone automatically.'
        }
        confirmLabel={
          confirm === 'mode'
            ? mode === 'break'
              ? 'Switch to Break Training'
              : 'Switch to OYO'
            : confirm === 'code'
              ? 'Regenerate Code'
              : 'Recalculate Entries'
        }
        cancelLabel="Cancel"
      />
      <ConfirmSheet
        open={blocker.state === 'blocked'}
        title="Discard Changes?"
        body="Your unsaved team settings will be lost."
        confirmLabel="Discard Changes"
        onConfirm={() => blocker.state === 'blocked' && blocker.proceed()}
        onClose={() => blocker.state === 'blocked' && blocker.reset()}
      />
    </div>
  );
}
