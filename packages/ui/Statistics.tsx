import { useState, type FormEvent } from 'react';
import { CalendarCheck, FileSpreadsheet } from 'lucide-react';
import type { Dispatch, Locale, Session } from '../contracts';
import type { Strings } from '../i18n';
import { dateValue, dayOffset, duration, exportSessions, totals } from './format';
import { History } from './History';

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

function indicators(result: ReturnType<typeof totals>, t: Strings, number: Intl.NumberFormat) {
  const average = (sum: number) => result.ratings ? `${number.format(sum / result.ratings)}/5` : t.noRatings;
  return [
    duration(result.active, t), result.completed, result.interrupted, result.breaks,
    average(result.focusRating), average(result.fatigueRating), result.ratings,
  ];
}

export function Statistics({ rows, locale, send, t }: { rows: Session[]; locale: Locale; send: Dispatch; t: Strings }) {
  const [preset, setPreset] = useState<Preset>('today');
  const [custom, setCustom] = useState<Period>();
  const [compare, setCompare] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const now = new Date();
  const today = dateValue(now);
  const defaultPeriod = { start: dayOffset(0, now), days: 1 };
  const selected = preset === 'custom' ? custom ?? defaultPeriod : {
    start: dayOffset(1 - daysByPreset[preset], now), days: daysByPreset[preset],
  };
  const previous = { start: dayOffset(-selected.days, selected.start), days: selected.days };
  const current = sessionsIn(rows, selected);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const present = indicators(totals(current), t, number);
  const earlier = compare ? indicators(totals(sessionsIn(rows, previous)), t, number) : [];
  const labels = [t.focusTime, t.completedSessions, t.interruptions, t.breaks, t.meanFocus, t.meanFatigue, t.ratings];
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
        <label className="check-line"><input type="checkbox" checked={compare} onChange={event => setCompare(event.currentTarget.checked)} />{t.comparePrevious}</label>
      </div>
      {compare ? <table className="stats-table">
        <caption className="sr-only">{t.comparePrevious}</caption>
        <thead><tr><th scope="col">{t.metric}</th><th scope="col">{t.currentPeriod}<small>{periodLabel(selected)}</small></th>
          <th scope="col">{t.previousPeriod}<small>{periodLabel(previous)}</small></th></tr></thead>
        <tbody>{labels.map((label, i) => <tr key={label}><th scope="row">{label}</th><td>{present[i]}</td><td>{earlier[i]}</td></tr>)}</tbody>
      </table> : <>
        <p className="muted stats-dates">{periodLabel(selected)}</p>
        <dl className="metrics">{labels.map((label, i) => <div key={label}>
          <dt>{label}</dt><dd className={present[i] === t.noRatings ? 'note' : undefined}>{present[i]}</dd>
        </div>)}</dl>
      </>}
      <p className="muted stats-caption">{t.selfReported}</p>
      <div className="actions stats-actions">
        <button type="button" onClick={() => exportSessions(current, 'focivelo-periodo.csv')}><FileSpreadsheet size={17} aria-hidden="true" />{t.exportPeriod}</button>
      </div>
    </section>
    <History key={`${+selected.start}/${selected.days}`} rows={current} locale={locale} send={send} t={t} />
  </>;
}
