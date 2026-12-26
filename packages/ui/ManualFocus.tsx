import { useState } from 'react';
import { Plus, Save } from 'lucide-react';
import type { Dispatch, Session, Task } from '../contracts';
import type { Strings } from '../i18n';
import { dateValue } from './format';

export function ManualFocus({ tasks, t, send, entry }: { tasks: Task[]; t: Strings; send: Dispatch; entry?: Session }) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  function dateTime(date: Date) {
    const two = (value: number) => String(value).padStart(2, '0');
    return dateValue(date) + 'T' + two(date.getHours()) + ':' + two(date.getMinutes());
  }
  const latest = dateTime(new Date());
  return <form className="fields manual-focus-form" onChange={() => setSaved(false)} onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const task = fields.get('task');
    const values = { minutes: Number(fields.get('minutes')),
      ended_utc: +new Date(String(fields.get('ended'))), task_id: task ? Number(task) : null };
    setSaving(true);
    try {
      setSaved(await send(entry ? { type: 'edit_manual_focus', id: entry.id, ...values } : { type: 'log_focus', ...values }));
    } finally { setSaving(false); }
  }}>
    <label>{t.focusMinutes}<input name="minutes" type="number" min="1" max="1440" required defaultValue={entry ? entry.active / 60000 : ''} /></label>
    <label>{t.endedAt}<input name="ended" type="datetime-local" required defaultValue={entry ? dateTime(new Date(entry.ended_utc)) : latest} /></label>
    <label>{t.taskTitle}<select name="task" defaultValue={entry?.task_id ?? ''}><option value="">{t.noLinkedTask}</option>
      {tasks.filter(task => !task.archived || task.id === entry?.task_id).map(task => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
    <button type="submit" disabled={saving}>{entry ? <Save size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
      {entry ? t.save : t.logFocus}</button>
    {saved && <small role="status">{t.loggedFocus}</small>}
  </form>;
}
