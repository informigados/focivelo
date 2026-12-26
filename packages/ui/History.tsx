import { useRef, useState } from 'react';
import { Armchair, CircleCheck, Coffee, Save, Target, Timer, Trash2, type LucideIcon } from 'lucide-react';
import type { Dispatch, Locale, Session, Task } from '../contracts';
import type { Strings } from '../i18n';
import { dayOffset, duration, totals } from './format';
import { Confirm } from './Timer';
import { ManualFocus } from './ManualFocus';
import { Pagination } from './Pagination';
import './indicators.css';

export function MetricCard({ label, value, icon: Icon, breakAccent = false, note = false }: {
  label: string; value: string | number; icon: LucideIcon; breakAccent?: boolean; note?: boolean;
}) {
  return <div className="metric-card" data-break={breakAccent || undefined}>
    <dt>{label}</dt>
    <dd className={note ? 'note' : undefined}>
      {value}<Icon className="metric-mark" size={48} strokeWidth={1.3} aria-hidden="true" />
    </dd>
  </div>;
}

export function Daily({ rows, t }: { rows: Session[]; t: Strings }) {
  const result = totals(rows);
  return <dl className="metrics daily-metrics">
    <MetricCard label={t.focusTime} value={duration(result.active, t)} icon={Timer} />
    <MetricCard label={t.completedSessions} value={result.completed} icon={CircleCheck} />
  </dl>;
}

const phaseIcons = { focus: Target, short: Coffee, long: Armchair };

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

export function History({ rows, tasks, locale, send, t }: { rows: Session[]; tasks: Task[]; locale: Locale; send: Dispatch; t: Strings }) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / 20));
  const current = Math.min(page, pages - 1);
  const [remove, setRemove] = useState<Session | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return <section className="panel wide-panel"><h2 ref={heading} tabIndex={-1}>{t.history}</h2>
    {rows.length === 0 ? <p className="empty">{t.noSessions}</p> : <ul className="history">
      {rows.slice().sort((a, b) => b.ended_utc - a.ended_utc || b.id - a.id).slice(current * 20, (current + 1) * 20).map(row => {
        const PhaseIcon = phaseIcons[row.phase];
        return <li key={row.id}>
          <div className="history-summary">
            <strong className="history-phase" data-break={row.phase !== 'focus' || undefined}>
              <PhaseIcon size={16} aria-hidden="true" />{t[row.phase]}
            </strong>
            <div className="history-session-meta">
              <span>{duration(row.active, t)} · {row.manual ? t.manualFocus : t[row.result]}</span>
              <time dateTime={new Date(row.ended_utc).toISOString()}>{date.format(row.ended_utc)}</time>
            </div>
          </div>
          {row.attribution && <p className="muted">{row.attribution.task}{row.attribution.project && ` · ${row.attribution.project}`}</p>}
          {row.manual && <details><summary>{t.editManual}</summary>
            <ManualFocus tasks={tasks} t={t} send={send} entry={row} />
            <button type="button" onClick={event => { event.currentTarget.focus(); setRemove(row); }}>
              <Trash2 size={16} aria-hidden="true" />{t.deleteManual}
            </button>
          </details>}
          {row.phase === 'focus' && !row.manual && <details><summary>{t.feedback}{row.feedback ? ` · ${row.feedback.focus}/5 · ${row.feedback.fatigue}/5` : ''}</summary>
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
        </li>;
      })}
    </ul>}
    <Pagination page={current} pages={pages} change={setPage} t={t} />
    {remove && <Confirm title={t.deleteManual} text={t.deleteManualPrompt} t={t} onClose={() => setRemove(null)}
      onAccept={() => void send({ type: 'delete_manual_focus', id: remove.id }).then(ok => { if (ok) heading.current?.focus(); })} />}
  </section>;
}

