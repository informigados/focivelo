import { useState, type FormEvent } from 'react';
import { BatteryLow, CalendarCheck, CircleCheck, CirclePause, Coffee, FileSpreadsheet, Folder, MessageSquareText, Target, Timer } from 'lucide-react';
import type { Context, Dispatch, Locale, Session, Task } from '../contracts';
import type { Strings } from '../i18n';
import { dateValue, dayOffset, duration, exportSessions, totals } from './format';
import { History, MetricCard } from './History';
import { ManualFocus } from './ManualFocus';

const daysByPreset = { today: 1, week: 7, month: 30 };
type Preset = keyof typeof daysByPreset | 'custom';
type Period = { start: Date; days: number };

function dateOrdinal(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const instant = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+instant) || instant.toISOString().slice(0, 10) !== value) return undefined;
  return +instant / 86_400_000;
}

function customPeriod(start: string, end: string, latest: string): Period | undefined {
  const from = dateOrdinal(start);
  const through = dateOrdinal(end);
  if (from === undefined || through === undefined || from > through || end > latest) return;
  const [year, month, day] = start.split('-').map(Number);
  const local = new Date(1970, 0, 1);
  local.setFullYear(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  return { start: local, days: through - from + 1 };
}

function sessionsIn(rows: Session[], period: Period) {
  const end = +dayOffset(period.days, period.start);
  return rows.filter(session => session.ended_utc >= +period.start && session.ended_utc < end);
}

export function Statistics({ rows, tasks, locale, send, t }: { rows: Session[]; tasks: Task[]; locale: Locale; send: Dispatch; t: Strings }) {
  const [preset, setPreset] = useState<Preset>('today');
  const [custom, setCustom] = useState<Period>();
  const [compare, setCompare] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [context, setContext] = useState<Context | ''>('');
  const [source, setSource] = useState<'timer' | 'manual' | ''>('');
  const now = new Date();
  const today = dateValue(now);
  const defaultPeriod = { start: dayOffset(0, now), days: 1 };
  const selected = preset === 'custom' ? custom ?? defaultPeriod : {
    start: dayOffset(1 - daysByPreset[preset], now), days: daysByPreset[preset],
  };
  const previous = { start: dayOffset(-selected.days, selected.start), days: selected.days };
  const filtered = rows.filter(row => (!context || row.context === context)
    && (!source || row.manual === (source === 'manual')));
  const current = sessionsIn(filtered, selected);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  type Totals = ReturnType<typeof totals>;
  const average = (result: Totals, sum: number) => result.ratings ? `${number.format(sum / result.ratings)}/5` : t.noRatings;
  const activity = [
    { label: t.focusTime, icon: Timer, measure: (result: Totals) => duration(result.active, t) },
    { label: t.completedSessions, icon: CircleCheck, measure: (result: Totals) => number.format(result.completed) },
    { label: t.interruptions, icon: CirclePause, measure: (result: Totals) => number.format(result.interrupted) },
    { label: t.breaks, icon: Coffee, measure: (result: Totals) => number.format(result.breaks), breakAccent: true },
  ];
  const feedback = [
    { label: t.meanFocus, icon: Target, measure: (result: Totals) => average(result, result.focusRating) },
    { label: t.meanFatigue, icon: BatteryLow, measure: (result: Totals) => average(result, result.fatigueRating) },
    { label: t.ratings, icon: MessageSquareText, measure: (result: Totals) => number.format(result.ratings) },
  ];
  const present = totals(current);
  const earlier = compare ? totals(sessionsIn(filtered, previous)) : null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });

  function periodLabel(period: Period) {
    const start = date.format(period.start);
    return period.days === 1 ? start : `${start} – ${date.format(dayOffset(period.days - 1, period.start))}`;
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const range = customPeriod(String(form.get('start') ?? ''), String(form.get('end') ?? ''), today);
    setInvalid(!range);
    if (range) setCustom(range);
  }

  return <>
    <section className="panel wide-panel">
      <div className="stats-controls">
        <div className="panel-head"><h2>{t.summary}</h2>
          <select aria-label={t.period} value={preset} onChange={event => {
            setInvalid(false);
            setPreset(event.currentTarget.value as Preset);
          }}>
            <option value="today">{t.today}</option><option value="week">{t.week}</option>
            <option value="month">{t.month}</option><option value="custom">{t.customPeriod}</option>
          </select>
        </div>
        {preset === 'custom' && <form className="fields" onSubmit={apply}>
          <label>{t.fromDate}<input type="date" name="start" required min="0001-01-01" max={today} defaultValue={dateValue(selected.start)} /></label>
          <label>{t.toDate}<input type="date" name="end" required min="0001-01-01" max={today} defaultValue={dateValue(dayOffset(selected.days - 1, selected.start))} /></label>
          <button type="submit"><CalendarCheck size={17} aria-hidden="true" />{t.applyPeriod}</button>
        </form>}
        {invalid && <p className="notice error" role="alert">{t.invalidPeriod}</p>}
        <div className="fields display-options">
          <label>{t.context}<select value={context} onChange={event => setContext(event.currentTarget.value as typeof context)}>
            <option value="">{t.allContexts}</option>
            {(['work', 'study', 'reading'] as const).map(item => <option key={item} value={item}>{t[item]}</option>)}
          </select></label>
          <label>{t.sessionSource}<select value={source} onChange={event => setSource(event.currentTarget.value as typeof source)}>
            <option value="">{t.allSources}</option><option value="timer">{t.timerFocus}</option><option value="manual">{t.manualFocus}</option>
          </select></label>
        </div>
        <label className="check-line"><input type="checkbox" checked={compare} onChange={event => setCompare(event.currentTarget.checked)} />{t.comparePrevious}</label>
      </div>
      {earlier ? <table className="stats-table">
        <caption className="sr-only">{t.comparePrevious}</caption>
        <thead><tr><th scope="col">{t.metric}</th><th scope="col">{t.currentPeriod}<small>{periodLabel(selected)}</small></th>
          <th scope="col">{t.previousPeriod}<small>{periodLabel(previous)}</small></th></tr></thead>
        <tbody>{[...activity, ...feedback].map(({ label, icon: Icon, measure }) => <tr key={label}>
          <th scope="row"><span className="stats-row-label"><Icon size={16} aria-hidden="true" />{label}</span></th>
          <td>{measure(present)}</td><td>{measure(earlier)}</td>
        </tr>)}</tbody>
      </table> : <>
        <p className="muted stats-dates">{periodLabel(selected)}</p>
        <div className="stats-indicators">
          <dl className="metrics activity-metrics">
            {activity.map(({ label, icon, measure, breakAccent }) => <MetricCard key={label}
              label={label} value={measure(present)} icon={icon} breakAccent={breakAccent} />)}
          </dl>
          <dl className="metrics feedback-metrics">
            {feedback.map(({ label, icon, measure }) => {
              const value = measure(present);
              return <MetricCard key={label} label={label} value={value} icon={icon} note={value === t.noRatings} />;
            })}
          </dl>
        </div>
      </>}
      <p className="muted stats-caption">{t.selfReported}</p>
      {present.manual > 0 && <p className="muted">{t.timerFocus} {duration(present.active - present.manual, t)} · {t.manualFocus} {duration(present.manual, t)}</p>}
      <div className="actions stats-actions">
        <button type="button" onClick={() => exportSessions(current, 'focivelo-periodo.csv')}><FileSpreadsheet size={17} aria-hidden="true" />{t.exportPeriod}</button>
      </div>
      <details className="task-details">
        <summary>{t.logFocus}</summary>
        <ManualFocus tasks={tasks} t={t} send={send} />
      </details>
      <ProjectFocus rows={current} locale={locale} t={t} />
    </section>
    <History key={`${+selected.start}/${selected.days}/${context}/${source}`} rows={current} tasks={tasks} locale={locale} send={send} t={t} />
  </>;
}

function ProjectFocus({ rows, locale, t }: { rows: Session[]; locale: Locale; t: Strings }) {
  const projects = new Map<string, { name: string; active: number; manual: number }>();
  for (const session of rows) {
    if (session.phase !== 'focus') continue;
    const name = session.attribution?.project ?? '';
    const key = name.toLowerCase();
    const value = projects.get(key) ?? { name, active: 0, manual: 0 };
    value.active += session.active;
    if (session.manual) value.manual += session.active;
    projects.set(key, value);
  }
  if (!projects.size) return null;
  const ordered = [...projects.values()].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name, locale));
  return <details className="task-details">
    <summary>{t.projectFocus}</summary>
    <dl className="project-focus-list">{ordered.map(({ name, active, manual }) => <div key={name}>
      <dt><Folder size={16} aria-hidden="true" />{name || t.noProject}</dt>
      <dd>{duration(active, t)}{manual > 0 && <small> · {t.manualFocus} {duration(manual, t)}</small>}</dd>
    </div>)}</dl>
  </details>;
}
