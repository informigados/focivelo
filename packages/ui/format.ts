import type { Session } from '../contracts';
import type { Strings } from '../i18n';

export function dayOffset(days: number, now = new Date()) {
  const local = new Date(now);
  local.setDate(local.getDate() + days);
  local.setHours(0, 0, 0, 0);
  return local;
}
export function dateValue(date: Date) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
export function duration(ms: number, t: Strings) {
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 && seconds > 0 ? `${seconds} ${t.seconds}` : `${Math.floor(seconds / 60)} ${t.min}`;
}
export function totals(rows: Session[]) {
  return rows.reduce((result, session) => {
    if (session.phase === 'focus') {
      result.active += session.active;
      if (session.manual) {
        result.manual += session.active;
        return result;
      }
      if (session.result === 'completed') result.completed++;
      else result.interrupted++;
      if (session.feedback) {
        result.ratings++;
        result.focusRating += session.feedback.focus;
        result.fatigueRating += session.feedback.fatigue;
      }
    } else if (session.result === 'completed') result.breaks++;
    return result;
  }, { active: 0, manual: 0, completed: 0, interrupted: 0, breaks: 0, ratings: 0, focusRating: 0, fatigueRating: 0 });
}

function csvText(value: string | undefined) {
  if (!value) return '';
  const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function exportSessions(rows: Session[], filename = 'focivelo-sessoes.csv') {
  const csv = [
    'id,phase,context,method,task_id,started_utc,ended_utc,active_ms,planned_ms,result,uncertain,focus_rating,fatigue_rating,source,task,project',
    ...rows.map(row => [row.id, row.phase, row.context, row.method, row.task_id,
      new Date(row.started_utc).toISOString(), new Date(row.ended_utc).toISOString(),
      row.active, row.planned, row.manual ? '' : row.result, row.uncertain, row.feedback?.focus, row.feedback?.fatigue,
      row.manual ? 'manual' : 'timer', csvText(row.attribution?.task), csvText(row.attribution?.project ?? undefined)].join(',')),
  ].join('\r\n');
  download(filename, csv, 'text/csv;charset=utf-8');
}
export function download(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
