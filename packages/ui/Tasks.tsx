import { useRef, useState, type FormEvent } from 'react';
import { Archive, CalendarDays, Check, Clock3, Folder, Inbox, ListTodo, Pencil, Plus, RotateCcw, Save, Tag, Target, Trash2, X } from 'lucide-react';
import type { Dispatch, Locale, Task, TaskDetails } from '../contracts';
import type { Strings } from '../i18n';
import { dateValue } from './format';
import { Confirm } from './Timer';

const tabs = { inbox: Inbox, today: CalendarDays, archived: Archive };
const keyFor = (name: string) => name.toLowerCase();
const emptyDetails: TaskDetails = { planned_for: null, project: null, tags: [], estimate_minutes: null };

function names(values: string[], locale: Locale) {
  const unique = new Map<string, string>();
  for (const value of values) {
    const key = keyFor(value);
    if (!unique.has(key)) unique.set(key, value);
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, locale));
}

export function Tasks({ tasks, selected, t, locale, send, compact = false, open }: {
  tasks: Task[]; selected: number | null; t: Strings; locale: Locale; send: Dispatch; compact?: boolean; open?: () => void;
}) {
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [tab, setTab] = useState<keyof typeof tabs>('inbox');
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [tag, setTag] = useState('');
  const [deleting, setDeleting] = useState<Task | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const today = dateValue(new Date());
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const projects = compact ? [] : names(tasks.flatMap(task => task.details.project ? [task.details.project] : []), locale);
  const tags = compact ? [] : names(tasks.flatMap(task => task.details.tags), locale);
  const activeProject = projects.some(name => keyFor(name) === project) ? project : '';
  const activeTag = tags.some(name => keyFor(name) === tag) ? tag : '';
  const search = keyFor(query.trim());
  const visible = tasks.filter(row => {
    if (compact) return !row.archived && !row.done;
    if (row.id === editing) return true;
    const { planned_for: day, project: group, tags: labels } = row.details;
    if (row.archived !== (tab === 'archived')) return false;
    if (tab === 'today' && !(day && (day === today || (!row.done && day < today)))) return false;
    if (activeProject && (!group || keyFor(group) !== activeProject)) return false;
    if (activeTag && !labels.some(label => keyFor(label) === activeTag)) return false;
    return [row.title, group ?? '', ...labels].some(value => keyFor(value).includes(search));
  });
  const pending = visible.filter(row => !row.done && !row.archived).length;
  const rows = compact ? visible.slice(0, 4) : visible;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const details = {
      ...emptyDetails,
      planned_for: tab === 'today' ? today : null,
      project: projects.find(name => keyFor(name) === activeProject) ?? null,
      tags: tags.filter(name => keyFor(name) === activeTag),
    };
    if (await send({ type: 'save_task', id: null, title, details })) setTitle('');
  }

  return <section className={'panel tasks-panel ' + (compact ? '' : 'wide-panel')} aria-label={t.tasks}>
    <div className="panel-head">
      {compact ? <h2>{t.tasks}</h2> : <div role="group" aria-label={t.tasks} className="segments">
        {(Object.entries(tabs) as [keyof typeof tabs, typeof Inbox][]).map(([value, Icon]) =>
          <button key={value} type="button" aria-pressed={tab === value} onClick={() => { setEditing(null); setTab(value); }}>
            <Icon size={16} aria-hidden="true" />{t[value]}
          </button>)}
      </div>}
      <small>{pending} {pending === 1 ? t.pendingOne : t.pending}</small>
    </div>
    {!compact && <>
      <input ref={searchField} className="task-search" type="search" aria-label={t.search} placeholder={t.search} value={query} onChange={e => setQuery(e.currentTarget.value)} />
      {(projects.length > 0 || tags.length > 0) && <div className="fields task-filters">
        {projects.length > 0 && <label>{t.filterProject}<select value={activeProject} onChange={e => setProject(e.currentTarget.value)}>
          <option value="">{t.allProjects}</option>{projects.map(name => <option key={keyFor(name)} value={keyFor(name)}>{name}</option>)}
        </select></label>}
        {tags.length > 0 && <label>{t.filterTag}<select value={activeTag} onChange={e => setTag(e.currentTarget.value)}>
          <option value="">{t.allTags}</option>{tags.map(name => <option key={keyFor(name)} value={keyFor(name)}>{name}</option>)}
        </select></label>}
      </div>}
      {(query || activeProject || activeTag) && <button type="button" className="text-button" onClick={() => {
        setQuery(''); setProject(''); setTag(''); searchField.current?.focus();
      }}><X size={16} aria-hidden="true" />{t.clearTaskFilters}</button>}
    </>}
    {!rows.length && <p className="empty">{tab === 'today' && !search && !activeProject && !activeTag ? t.emptyToday : t.emptyTasks}</p>}
    <ul className="task-list">
      {rows.map(row => <li key={row.id}>
        {editing === row.id ? <TaskEditor task={row} projects={projects} t={t} send={send} close={() => setEditing(null)} /> : <>
          <div className="task-row">
          <label className={row.done ? 'done' : ''}>
            <input type="checkbox" checked={row.done} disabled={row.archived}
              onChange={e => void send({ type: 'complete_task', id: row.id, done: e.currentTarget.checked })} />
            <span>{row.title}</span>
          </label>
          {!row.archived && !row.done && <button className="subtle small-button" aria-pressed={row.id === selected}
            onClick={() => void send({ type: 'select_task', id: row.id === selected ? null : row.id })}>
            {row.id === selected ? <Check size={15} aria-hidden="true" /> : <Target size={15} aria-hidden="true" />}
            {row.id === selected ? t.selected : t.chooseTask}
          </button>}
          {!compact && <>
            {!row.archived && <button className="icon-button" aria-label={`${t.edit} ${row.title}`} title={t.edit} onClick={() => setEditing(row.id)}><Pencil size={16} aria-hidden="true" /></button>}
            <button className="icon-button" aria-label={`${row.archived ? t.restore : t.archive} ${row.title}`} title={row.archived ? t.restore : t.archive}
              onClick={() => void send({ type: 'archive_task', id: row.id, archived: !row.archived })}>{row.archived ? <RotateCcw size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}</button>
            {row.archived && <button className="icon-button" aria-label={`${t.deleteTask} ${row.title}`} title={t.deleteTask}
              onClick={event => {
                event.currentTarget.focus();
                setDeleting(row);
              }}><Trash2 size={16} aria-hidden="true" /></button>}
          </>}
          </div>
          {!compact && <TaskMetadata details={row.details} t={t} date={date} />}
        </>}
      </li>)}
    </ul>
    {tab !== 'archived' && <form className="task-form" onSubmit={submit}>
      <input required aria-label={t.addTask} placeholder={t.addTask} maxLength={160} value={title} onChange={e => setTitle(e.currentTarget.value)} />
      <button className="icon-button" aria-label={t.addTask} title={t.addTask}><Plus size={19} aria-hidden="true" /></button>
    </form>}
    {compact && open && visible.length > 4 && <button className="text-button" onClick={open}><ListTodo size={17} aria-hidden="true" />{t.fullTasks}</button>}
    {deleting && <Confirm title={`${t.deleteTask} · ${deleting.title}`} text={t.deleteTaskPrompt} t={t}
      onClose={() => setDeleting(null)} onAccept={() => void send({ type: 'delete_task', id: deleting.id }).then(ok => {
        if (ok) searchField.current?.focus();
      })} />}
  </section>;
}

function TaskMetadata({ details, t, date }: { details: TaskDetails; t: Strings; date: Intl.DateTimeFormat }) {
  const { planned_for: day, project, tags, estimate_minutes: estimate } = details;
  if (!day && !project && !tags.length && estimate === null) return null;
  return <div className="task-meta">
    {day && <span><CalendarDays size={14} aria-hidden="true" /><span className="sr-only">{t.taskDate} </span>
      <time dateTime={day}>{date.format(new Date(day + 'T00:00:00Z'))}</time></span>}
    {project && <span><Folder size={14} aria-hidden="true" /><span className="sr-only">{t.taskProject} </span>{project}</span>}
    {tags.map(tag => <span key={tag}><Tag size={14} aria-hidden="true" /><span className="sr-only">{t.taskTags} </span>{tag}</span>)}
    {estimate !== null && <span><Clock3 size={14} aria-hidden="true" /><span className="sr-only">{t.taskEstimate} </span>{estimate} {t.min}</span>}
  </div>;
}

function TaskEditor({ task, projects, t, send, close }: {
  task: Task; projects: string[]; t: Strings; send: Dispatch; close: () => void;
}) {
  const [tooMany, setTooMany] = useState(false);
  const details = task.details;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const tags = String(fields.get('tags') ?? '').split(',').map(tag => tag.trim()).filter(Boolean);
    if (tags.length > 8 || tags.some(tag => [...tag].length > 32)) { setTooMany(true); return; }
    const estimate = fields.get('estimate');
    if (await send({
      type: 'save_task', id: task.id, title: String(fields.get('title') ?? ''),
      details: {
        project: String(fields.get('project') ?? '').trim() || null, tags,
        planned_for: String(fields.get('day') ?? '') || null,
        estimate_minutes: estimate ? Number(estimate) : null,
      },
    })) close();
  }
  return <form className="task-editor" onSubmit={save}>
    <label>{t.taskTitle}<input autoFocus name="title" required maxLength={160} defaultValue={task.title} /></label>
    <div className="fields">
      <label>{t.taskDate}<input name="day" type="date" min="0001-01-01" max="9999-12-31" defaultValue={details.planned_for ?? ''} /></label>
      <label>{t.taskEstimate}<input name="estimate" type="number" min={1} max={1440} defaultValue={details.estimate_minutes ?? ''} /></label>
      <label>{t.taskProject}<input name="project" maxLength={48} list="focivelo-task-projects" defaultValue={details.project ?? ''} /></label>
      <label>{t.taskTags}<input name="tags" aria-describedby="task-tags-help" maxLength={272} defaultValue={details.tags.join(', ')}
        onChange={() => setTooMany(false)} /></label>
      <datalist id="focivelo-task-projects">{projects.map(name => <option key={name} value={name} />)}</datalist>
    </div>
    <small id="task-tags-help">{t.tagsHelp}</small>
    {tooMany && <p className="error" role="alert">{t.tagsLimit}</p>}
    <div className="actions">
      <button type="submit" className="primary"><Save size={17} aria-hidden="true" />{t.save}</button>
      <button type="button" onClick={close}><X size={16} aria-hidden="true" />{t.cancel}</button>
    </div>
  </form>;
}
