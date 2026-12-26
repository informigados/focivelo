import { useState, type FormEvent } from 'react';
import { CalendarCheck, Check, Coffee, Equal, Eye, RotateCcw, Save, Target, Undo2 } from 'lucide-react';
import type { Context, DailyGoal, Dispatch, Locale, Session, Snapshot, WeeklyGoals } from '../contracts';
import type { Strings } from '../i18n';
import { dateValue, dayOffset } from './format';
import { Confirm } from './Timer';

const emptyGoals: WeeklyGoals = { focus_days: null, breaks: null };
const contexts: Context[] = ['work', 'study', 'reading'];

function goalProgress(rows: Session[], context: Context, start: Date, now: Date) {
  const days = new Set<string>();
  const end = +dayOffset(7, start);
  let breaks = 0;
  for (const row of rows) {
    if (row.context !== context || row.uncertain || row.ended_utc < +start || row.ended_utc >= end || row.ended_utc > +now) continue;
    if (row.phase === 'focus' && row.active > 0) days.add(dateValue(new Date(row.ended_utc)));
    if (row.phase !== 'focus' && row.result === 'completed') breaks++;
  }
  return { focus_days: days.size, breaks };
}

function Goals({ goals, rows, context, locale, send, t }: {
  goals: WeeklyGoals; rows: Session[]; context: Context; locale: Locale; send: Dispatch; t: Strings;
}) {
  const now = new Date();
  const start = dayOffset(-((now.getDay() + 6) % 7), now);
  const progress = goalProgress(rows, context, start, now);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const fields = [
    { key: 'focus_days', label: t.goalFocusDays, max: 7, icon: CalendarCheck },
    { key: 'breaks', label: t.goalBreaks, max: 35, icon: Coffee },
  ] as const;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => {
      const field = fields.get(name);
      return field ? Number(field) : null;
    };
    await send({ type: 'set_weekly_goals', context, goals: { focus_days: value('focus_days'), breaks: value('breaks') } });
  }

  return <section className="panel wide-panel">
    <div className="panel-head"><h2>{t.weeklyGoals}</h2><small>{date.format(start)} – {date.format(dayOffset(6, start))}</small></div>
    <p className="muted">{t.goalsHelp}</p>
    <form className="goal-settings" key={`${context}/${goals.focus_days}/${goals.breaks}`} onSubmit={save}>
      <ul className="weekly-goals">
        {fields.map(({ key, label, max, icon: Icon }) => {
          const target = goals[key];
          return <li key={key} data-break={key === 'breaks' || undefined}>
            <label className="goal-setting">
              <span className="goal-name"><Icon size={18} aria-hidden="true" />{label}</span>
              <input name={key} type="number" min={1} max={max} defaultValue={target ?? ''} />
            </label>
            {target !== null && <div className="goal-progress">
              <progress aria-label={label} max={target} value={Math.min(progress[key], target)} />
              <strong>{progress[key]} / {target}</strong>
            </div>}
          </li>;
        })}
      </ul>
      <button type="submit"><Save size={17} aria-hidden="true" />{t.saveGoals}</button>
    </form>
  </section>;
}

export function DailyProgress({ goal, rows, t }: { goal: DailyGoal; rows: Session[]; t: Strings }) {
  const now = new Date();
  const start = +dayOffset(0, now);
  const today = rows.filter(row => row.phase === 'focus' && !row.uncertain && row.ended_utc >= start && row.ended_utc <= +now);
  const progress = goal.unit === 'sessions' ? today.filter(row => !row.manual && row.result === 'completed').length
    : Math.floor(today.reduce((sum, row) => sum + row.active, 0) / 60_000);
  return <div className="daily-progress">
    <progress aria-label={t.dailyGoal} max={goal.target} value={Math.min(progress, goal.target)} />
    <strong>{progress} / {goal.target} {goal.unit === 'minutes' ? t.min : t.goalSessions.toLocaleLowerCase()}</strong>
  </div>;
}

function Daily({ goal, rows, send, t }: { goal: DailyGoal | null; rows: Session[]; send: Dispatch; t: Strings }) {
  const [unit, setUnit] = useState<DailyGoal['unit'] | ''>(goal?.unit ?? '');
  return <section className="panel wide-panel">
    <div className="panel-head"><h2>{t.dailyGoal}</h2><Target size={19} aria-hidden="true" /></div>
    <p className="muted">{t.dailyGoalHelp}</p>
    {goal && <DailyProgress goal={goal} rows={rows} t={t} />}
    <form className="fields daily-goal" onSubmit={event => {
      event.preventDefault();
      const target = Number(new FormData(event.currentTarget).get('target'));
      void send({ type: 'set_daily_goal', goal: unit ? { unit, target } : null });
    }}>
      <label>{t.goalUnit}<select value={unit} onChange={event => setUnit(event.currentTarget.value as typeof unit)}>
        <option value="">{t.goalOff}</option>
        <option value="minutes">{t.focusMinutes}</option>
        <option value="sessions">{t.goalSessions}</option>
      </select></label>
      {unit && <label>{t.goalTarget}<input key={unit} name="target" type="number" min={1} max={unit === 'minutes' ? 1440 : 48}
        required defaultValue={unit === goal?.unit ? goal.target : ''} /></label>}
      <button type="submit"><Save size={17} aria-hidden="true" />{t.save}</button>
    </form>
  </section>;
}

export function Rhythm({ view, send, t, locale }: { view: Snapshot; send: Dispatch; t: Strings; locale: Locale }) {
  const { preferences, context, timer, rhythms, sessions } = view.data;
  const { suggestion, rhythm_status: status, adaptive_plan: plan } = view;
  const [confirm, setConfirm] = useState(false);
  const ready = timer.status === 'ready';
  const profile = rhythms.find(item => item.context === context);
  const undo = profile?.log.some(item => item.accepted && item.created >= profile.reset_at
    && item.proposal.focus === profile.plan.focus && item.proposal.short === profile.plan.short);
  return <>
    <section className="panel wide-panel">
      <div className="panel-head"><h2>{t.suggestion}</h2>
        <label>{t.context} <select disabled={!ready} value={context} onChange={e => void send({ type: 'select_context', context: e.currentTarget.value as Context })}>
          {contexts.map(item => <option key={item} value={item}>{t[item]}</option>)}
        </select></label>
      </div>
      <div className="rhythm-plan">
        <p className="muted">{t.adaptivePlan}</p>
        <dl>
          <div><dt><Target size={16} aria-hidden="true" />{t.focus}</dt><dd>{plan.focus} {t.min}</dd></div>
          <div data-break="true"><dt><Coffee size={16} aria-hidden="true" />{t.short}</dt><dd>{plan.short} {t.min}</dd></div>
        </dl>
      </div>
      <div className="rhythm-suggestions">
        <label className="check-line"><input type="checkbox" checked={preferences.adaptation} aria-describedby="rhythm-suggestions-help"
          onChange={e => void send({ type: 'set_adaptation', enabled: e.currentTarget.checked })} />{t.consent}</label>
        <p className="muted" id="rhythm-suggestions-help">{t.consentInfo}</p>
      </div>
      {suggestion ? <div className="proposal">
        <strong>{suggestion.previous.focus}/{suggestion.previous.short} → {suggestion.proposal.focus}/{suggestion.proposal.short} {t.min}</strong>
        <dl>{[
          [t.evidence, suggestion.samples], [t.days, suggestion.days], [t.medianFocus, `${suggestion.focus}/5`],
          [t.medianFatigue, `${suggestion.fatigue}/5`], [t.interruptions, suggestion.interrupted],
          [t.respects, `${suggestion.breaks}/${suggestion.expected_breaks}`],
        ].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        <div className="actions">
          {suggestion.id === 0 ? <button className="primary" onClick={() => void send({ type: 'save_suggestion' })}><Eye size={17} aria-hidden="true" />{t.viewProposal}</button> : <>
            <button className="primary" disabled={!ready} onClick={() => void send({ type: 'decide', id: suggestion.id, accept: true })}><Check size={17} aria-hidden="true" />{t.accept}</button>
            <button onClick={() => void send({ type: 'decide', id: suggestion.id, accept: false })}><Equal size={17} aria-hidden="true" />{t.decline}</button>
          </>}
        </div>
      </div> : status.type === 'learning' ? <div className="notice">
        <strong>{t.learning}</strong><p>{t.learningInfo}</p>
        <small>{t.evidence} {status.samples}/5 · {t.days} {status.days}/3</small>
      </div> : status.type === 'steady' || status.type === 'cooldown' ? <p className="notice" role="status">
        {status.type === 'steady' ? t.rhythmSteady : t.rhythmCooldown}
      </p> : null}
      {(preferences.adaptation || Boolean(profile?.log.length)) && <div className="actions">
        {undo && <button disabled={!ready} onClick={() => void send({ type: 'undo_rhythm' })}><Undo2 size={17} aria-hidden="true" />{t.undo}</button>}
        <button disabled={!ready} onClick={() => setConfirm(true)}><RotateCcw size={17} aria-hidden="true" />{t.resetRhythm}</button>
      </div>}
      {confirm && <Confirm title={t.resetRhythm} text={t.resetRhythmPrompt} t={t} onClose={() => setConfirm(false)}
        onAccept={() => void send({ type: 'reset_rhythm' })} />}
    </section>
    <Goals goals={profile?.goals ?? emptyGoals} rows={sessions ?? []} context={context} locale={locale} send={send} t={t} />
    <Daily key={JSON.stringify(preferences.daily_goal)} goal={preferences.daily_goal} rows={sessions ?? []} send={send} t={t} />
  </>;
}
