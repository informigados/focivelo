import { useState } from 'react';
import { ChevronDown, Save } from 'lucide-react';
import type { Dispatch, Locale, Session } from '../contracts';
import type { Strings } from '../i18n';
import { dayOffset, duration, totals } from './format';

export function Daily({ rows, t }: { rows: Session[]; t: Strings }) {
  const result = totals(rows);
  return <dl className="metrics">
    <div><dt>{t.focusTime}</dt><dd>{duration(result.active, t)}</dd></div>
    <div><dt>{t.completedSessions}</dt><dd>{result.completed}</dd></div>
  </dl>;
}

export function WeekBars({ rows, locale, t }: { rows: Session[]; locale: Locale; t: Strings }) {
  const labels = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = dayOffset(i - 6);
    return { start, value: totals(rows.filter(row => row.ended_utc >= +start && row.ended_utc < +dayOffset(i - 5))).active };
  });
  const max = Math.max(1, ...days.map(day => day.value));
  return <ul className="week-bars" aria-label={t.weekly}>
    {days.map(({ start, value }) => <li key={+start} title={`${labels.format(start)} · ${duration(value, t)}`}>
      <svg viewBox="0 0 24 40" aria-hidden="true"><rect className="bar-track" x="2" y="36" width="20" height="4" rx="2" />
        {value > 0 && <rect x="2" y={40 - Math.max(4, 40 * value / max)} width="20" height={Math.max(4, 40 * value / max)} rx="4" />}</svg>
      <small>{labels.format(start).replace('.', '')}<span className="sr-only"> {duration(value, t)}</span></small>
    </li>)}
  </ul>;
}

export function History({ rows, locale, send, t }: { rows: Session[]; locale: Locale; send: Dispatch; t: Strings }) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const [limit, setLimit] = useState(20);
  return <section className="panel wide-panel"><h2>{t.history}</h2>
    {rows.length === 0 ? <p className="empty">{t.noSessions}</p> : <ul className="history">
      {rows.slice().sort((a, b) => b.ended_utc - a.ended_utc || b.id - a.id).slice(0, limit).map(row => <li key={row.id}>
        <div className="history-summary"><strong>{t[row.phase]}</strong>
          <span>{duration(row.active, t)} · {t[row.result]}</span><time dateTime={new Date(row.ended_utc).toISOString()}>{date.format(row.ended_utc)}</time></div>
        {row.phase === 'focus' && <details><summary>{t.feedback}{row.feedback ? ` · ${row.feedback.focus}/5 · ${row.feedback.fatigue}/5` : ''}</summary>
          <form className="fields" onSubmit={async e => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            await send({ type: 'rate', id: row.id, focus: Number(form.get('focus')), fatigue: Number(form.get('fatigue')) });
          }}>
            <label>{t.concentration}<input required name="focus" type="number" min={1} max={5} defaultValue={row.feedback?.focus} /></label>
            <label>{t.fatigue}<input required name="fatigue" type="number" min={1} max={5} defaultValue={row.feedback?.fatigue} /></label>
            <small>{t.ratingHelp}</small><button><Save size={17} aria-hidden="true" />{t.save}</button>
          </form>
        </details>}
      </li>)}
    </ul>}
    {rows.length > limit && <button onClick={() => setLimit(limit + 20)}><ChevronDown size={17} aria-hidden="true" />{t.showMoreSessions}</button>}
  </section>;
}

