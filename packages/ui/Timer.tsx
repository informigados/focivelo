import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Armchair, ArrowRight, Check, CirclePause, Coffee, Grip, Pin, PinOff, Play, RotateCcw, SkipForward, SlidersHorizontal, Target, X } from 'lucide-react';
import type { CounterEffect, Dispatch, Method, Phase, Snapshot } from '../contracts';
import type { Strings } from '../i18n';

export const methods: Method[] = ['adaptive', 'classic', 'light', 'deep', 'free', 'custom'];
export const phases: Phase[] = ['focus', 'short', 'long'];
const phaseIcons = { focus: Target, short: Coffee, long: Armchair };

export function Confirm({ title, text, t, onAccept, onClose }: {
  title: string; text: ReactNode; t: Strings; onAccept: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const close = () => { ref.current?.close(); onClose(); };
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="confirmation-title">
    <h2 id="confirmation-title">{title}</h2>{typeof text === 'string' ? <p>{text}</p> : text}
    <div className="actions">
      <button type="button" autoFocus onClick={close}><X size={17} aria-hidden="true" />{t.cancel}</button>
      <button type="button" className="primary" onClick={() => { onAccept(); close(); }}><Check size={17} aria-hidden="true" />{t.confirm}</button>
    </div>
  </dialog>;
}

export function useClock(view: Snapshot, at: number) {
  const [now, setNow] = useState(at);
  const running = view.data.timer.status === 'running';
  useEffect(() => {
    if (!running) return;
    const tick = () => { if (!document.hidden) setNow(performance.now()); };
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [running]);
  const elapsed = view.elapsed + (running ? Math.max(0, now - at) : 0);
  const left = view.planned === null ? elapsed : Math.max(0, view.planned - elapsed);
  const seconds = view.planned === null ? Math.floor(left / 1000) : Math.ceil(left / 1000);
  return {
    text: [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':'),
    ratio: view.planned === null ? Math.min(elapsed / 3_600_000, 1) : left / view.planned,
  };
}

export const timerLabel = (view: Snapshot, t: Strings) => view.data.timer.status === 'running' ? t.pause
  : view.data.timer.status === 'paused' ? t.resume : view.data.timer.phase === 'focus' ? t.startFocus : t.startBreak;

function displayRatio(ratio: number, effect: CounterEffect, countUp: boolean) {
  if (effect !== 'steps') return ratio;
  return (countUp ? Math.floor(ratio * 4) : Math.ceil(ratio * 4)) / 4;
}

function ClockDigits({ text, effect, running }: { text: string; effect: CounterEffect; running: boolean }) {
  return effect === 'fade' && running ? <span className="clock-fade" key={text}>{text}</span> : text;
}

function ClockRing({ ratio, effect }: { ratio: number; effect: CounterEffect }) {
  return <svg viewBox="0 0 324 324" aria-hidden="true" className="dial-art" data-effect={effect}>
    <circle cx="162" cy="162" r="153" className="dial-track" />
    <circle cx="162" cy="162" r="139" className="dial-ticks" />
    {effect !== 'still' && effect !== 'fade' && <circle cx="162" cy="162" r="153" pathLength="100" strokeDasharray={`${ratio * 100} 100`} transform="rotate(-90 162 162)" className="dial-progress" />}
    {effect === 'sweep' && <circle cx="162" cy="9" r="4.8" className="dial-dot" transform={`rotate(${ratio * 360} 162 162)`} />}
  </svg>;
}

export function CounterPreview({ effect, t }: { effect: CounterEffect; t: Strings }) {
  const [frame, setFrame] = useState<number | null>(null);
  useEffect(() => {
    if (frame === null || frame >= 3) return;
    const timeout = window.setTimeout(() => setFrame(frame + 1), 850);
    return () => window.clearTimeout(timeout);
  }, [frame]);
  const ratio = frame === null ? .75 : 1 - frame / 4;
  const text = frame === null ? '18:45' : ['25:00', '18:45', '12:30', '06:15'][frame] ?? '06:15';
  return <div className="counter-preview">
    <div className="dial" aria-hidden="true">
      <ClockRing ratio={displayRatio(ratio, effect, false)} effect={effect} />
      <span className="preview-digits"><ClockDigits text={text} effect={effect} running={frame !== null} /></span>
    </div>
    <div><p>{t.counterPreview}</p><button type="button" disabled={frame !== null && frame < 3}
      onClick={() => setFrame(0)}><Play size={16} aria-hidden="true" />{t.replayPreview}</button></div>
  </div>;
}

function timerStatus(view: Snapshot, t: Strings) {
  const { phase, status, last_result: result } = view.data.timer;
  const current = `${t[phase]} · ${t[status]}`;
  return result ? `${t[result]}. ${current}` : current;
}

export function Timer({ view, at, t, send, immersive }: { view: Snapshot; at: number; t: Strings; send: Dispatch; immersive: boolean }) {
  const [confirm, setConfirm] = useState<'reset' | 'finish' | null>(null);
  const { text, ratio } = useClock(view, at);
  const { timer, method, tasks, selected, completed_in_cycle } = view.data;
  const effect = view.data.preferences.appearance.counter_effect;
  const ready = timer.status === 'ready';
  const running = timer.status === 'running';
  const linked = timer.entry ? timer.entry.task_id : selected;
  const task = timer.phase === 'focus' ? tasks.find(row => row.id === linked) : undefined;
  return <section className="panel timer-panel" aria-label={t.timer}>
    {!immersive && <>
      <div className="panel-head"><h2>{t.timer}</h2>
        <div className="method-control">
          <SlidersHorizontal size={16} aria-hidden="true" />
          <select aria-label={t.method} disabled={!ready} value={method} onChange={e => void send({ type: 'select_method', method: e.currentTarget.value as Method })}>
            {methods.map(item => <option key={item} value={item}>{t[item]}</option>)}
          </select>
        </div>
      </div>
      <div className="segments" role="group" aria-label={t.phase}>
        {phases.map(phase => {
          const Icon = phaseIcons[phase];
          return <button key={phase} aria-pressed={timer.phase === phase} disabled={!ready}
            onClick={() => void send({ type: 'select_phase', phase })}><Icon size={16} aria-hidden="true" />{t[phase]}</button>;
        })}
      </div>
    </>}
    <div className={'dial ' + (timer.phase === 'focus' ? '' : 'break-dial')}>
      <ClockRing ratio={displayRatio(ratio, effect, view.planned === null)} effect={effect} />
      <div className="dial-copy">
        <span className="phase-name">{timer.phase === 'focus' ? t.focusSession : t[timer.phase]}</span>
        <span role="timer" aria-live="off" className="clock" data-long={text.length > 5 || undefined}><ClockDigits text={text} effect={effect} running={running} /></span>
        {timer.phase === 'focus' && <span className="dial-task" title={task?.title}>{task?.title ?? t.focusCaption}</span>}
      </div>
    </div>
    {!immersive && method !== 'free' && <div className="cycle" aria-label={t.cycle}>
      {Array.from({ length: view.plan.cycles }, (_, i) => <span key={i} aria-hidden="true" className={i <= completed_in_cycle ? 'on' : ''} />)}
      <small>{Math.min(completed_in_cycle + 1, view.plan.cycles)} / {view.plan.cycles}</small>
    </div>}
    <div className="timer-actions">
      <button className="icon-button" disabled={ready} aria-label={t.reset} title={t.reset} onClick={() => setConfirm('reset')}><RotateCcw size={19} aria-hidden="true" /></button>
      <button className="primary timer-action" aria-keyshortcuts={view.data.preferences.appearance.timer_shortcut ? 'Space' : undefined}
        onClick={() => void send({ type: running ? 'pause' : 'start' })}>
        {running ? <CirclePause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}{timerLabel(view, t)}
      </button>
      <button className="icon-button" disabled={ready} aria-label={t.finish} title={t.finish} onClick={() => setConfirm('finish')}><SkipForward size={19} aria-hidden="true" /></button>
    </div>
    {timer.recovered && <p className="notice" role="status">{t.recovered}</p>}
    <div className={immersive ? 'immersive-status' : 'timer-foot'}>
      {!immersive && <div><small><ArrowRight size={14} aria-hidden="true" />{t.next}</small><strong>{t[view.next_phase]} · {view.next_minutes === null ? t.upcomingFree : `${view.next_minutes} ${t.min}`}</strong></div>}
      <span className="timer-state" role="status"><i aria-hidden="true" />{timerStatus(view, t)}</span>
    </div>
    {confirm && <Confirm title={t[confirm]} text={t[confirm === 'reset' ? 'resetPrompt' : 'finishPrompt']} t={t}
      onClose={() => setConfirm(null)} onAccept={() => void send({ type: confirm })} />}
  </section>;
}

export function MiniTimer({ view, at, t, send, close, notice }: {
  view: Snapshot; at: number; t: Strings; send: Dispatch; close: () => void; notice: ReactNode;
}) {
  const { text, ratio } = useClock(view, at);
  const { timer, preferences } = view.data;
  const { layout, pinned, surface } = preferences.widget;
  const effect = preferences.appearance.counter_effect;
  const running = timer.status === 'running';
  const amount = displayRatio(ratio, effect, view.planned === null);
  const primary = <button className="primary mini-toggle" aria-keyshortcuts={preferences.appearance.timer_shortcut ? 'Space' : undefined}
    title={timerLabel(view, t)} onClick={() => void send({ type: running ? 'pause' : 'start' })}>
    {running ? <CirclePause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
    <span className={layout === 'bar' ? 'sr-only' : undefined}>{timerLabel(view, t)}</span>
  </button>;
  const tools = <div className="mini-tools">
    <button className="icon-button" aria-pressed={pinned} aria-label={t.pin} title={pinned ? t.unpin : t.pin}
      onClick={() => void send({ type: 'pin_widget', pinned: !pinned })}>{pinned ? <Pin size={16} aria-hidden="true" /> : <PinOff size={16} aria-hidden="true" />}</button>
    <button className="icon-button" aria-label={t.closeWidget} title={t.closeWidget} onClick={close}><X size={17} aria-hidden="true" /></button>
  </div>;
  return <main aria-label={t.widgetTitle} data-surface={surface} className={`mini mini-${layout}${timer.phase === 'focus' ? '' : ' mini-break'}`}>
    <div className="mini-face" data-tauri-drag-region="deep" title={t.widgetDrag}>
      {layout === 'circular' && <ClockRing ratio={amount} effect={effect} />}
      {layout === 'horizontal' && <img src="/brand/icone-app.svg" width="40" height="40" alt="" draggable={false} />}
      <div className="mini-readout">
        <small><Grip size={12} aria-hidden="true" />{t[timer.phase]}</small>
        <strong role="timer" aria-live="off" data-long={text.length > 5 || undefined}><ClockDigits text={text} effect={effect} running={running} /></strong>
      </div>
    </div>
    <div className="mini-actions">
      {layout === 'horizontal' ? <>{tools}{primary}</> : <>{primary}{tools}</>}
    </div>
    {layout !== 'circular' && <svg aria-hidden="true" className="mini-progress" viewBox="0 0 100 2" preserveAspectRatio="none">
      <rect width="100" height="2" />{(effect === 'sweep' || effect === 'steps') && <rect width={amount * 100} height="2" />}
    </svg>}
    <p className={layout === 'bar' ? 'sr-only' : 'mini-status'} role="status">
      {timer.last_result && `${t[timer.last_result]}. `}
      <span className={timer.last_result ? 'sr-only' : undefined}>
        <span className="sr-only">{t[timer.phase]} · </span>{t[timer.status]}
      </span>
    </p>
    {timer.recovered && <p className="notice" role="status">{t.recovered}</p>}
    {notice}
  </main>;
}
