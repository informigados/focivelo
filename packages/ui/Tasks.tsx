import { useLayoutEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Archive, ArrowDown, ArrowUp, CalendarDays, Check, Clock3, Flag, Folder, GripVertical, Inbox, ListTodo, Pencil, Plus, Repeat2, RotateCcw, Save, SkipForward, Tag, Target, Trash2, X } from 'lucide-react';
import type { Dispatch, Locale, Priority, Repeat, Session, Subtask, Task, TaskDetails, TaskOrder } from '../contracts';
import type { Strings } from '../i18n';
import { dateValue, duration } from './format';
import { Confirm } from './Timer';
import { Pagination } from './Pagination';

const tabs = { inbox: Inbox, today: CalendarDays, archived: Archive };
const keyFor = (name: string) => name.toLowerCase();
const searchKey = (text: string) => keyFor(text.normalize('NFD').replace(/\p{M}/gu, ''));
const emptyDetails: TaskDetails = { planned_for: null, project: null, tags: [], estimate_minutes: null,
  notes: null, priority: null, due_on: null, repeat: null, repeat_days: 0, subtasks: [] };
const priorities: Priority[] = ['low', 'normal', 'high'];
const repeats: Repeat[] = ['daily', 'weekly', 'weekdays'];
const repeatLabel = { daily: 'repeatDaily', weekly: 'repeatWeekly', weekdays: 'repeatWeekdays' } as const;

function weekdayName(day: number, locale: Locale, format: 'short' | 'long') {
  return new Intl.DateTimeFormat(locale, { weekday: format, timeZone: 'UTC' }).format(Date.UTC(2024, 0, day + 1));
}

function names(values: string[], locale: Locale) {
  const unique = new Map<string, string>();
  for (const value of values) {
    const key = keyFor(value);
    if (!unique.has(key)) unique.set(key, value);
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, locale));
}

export function Tasks({ tasks, sessions = [], selected, t, locale, send, compact = false, open, order = 'created' }: {
  tasks: Task[]; sessions?: Session[]; selected: number | null; t: Strings; locale: Locale; send: Dispatch; compact?: boolean; open?: () => void; order?: TaskOrder;
}) {
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [tab, setTab] = useState<keyof typeof tabs>('inbox');
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [tag, setTag] = useState('');
  const [priority, setPriority] = useState<Priority | 'none' | ''>('');
  const [skipping, setSkipping] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(() => new Set());
  const [batch, setBatch] = useState<Task[] | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [drop, setDrop] = useState<{ id: number; before: boolean } | null>(null);
  const [moved, setMoved] = useState('');
  const dragSource = useRef<number | null>(null);
  const moving = useRef(false);
  const focusAfterMove = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const today = dateValue(new Date());
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const projects = compact ? [] : names(tasks.flatMap(task => task.details.project ? [task.details.project] : []), locale);
  const tags = compact ? [] : names(tasks.flatMap(task => task.details.tags), locale);
  const activeProject = projects.some(name => keyFor(name) === project) ? project : '';
  const activeTag = tags.some(name => keyFor(name) === tag) ? tag : '';
  const search = keyFor(query.trim());
  const terms = search ? searchKey(search).split(/\s+/) : [];
  const visible = tasks.filter(row => {
    if (compact) return !row.archived && !row.done;
    if (row.id === editing) return true;
    const { planned_for: day, project: group, tags: labels, due_on, notes } = row.details;
    if (row.archived !== (tab === 'archived')) return false;
    if (tab === 'today' && ![day, due_on].some(date => date && (date === today || (!row.done && date < today)))) return false;
    if (activeProject && (!group || keyFor(group) !== activeProject)) return false;
    if (activeTag && !labels.some(label => keyFor(label) === activeTag)) return false;
    if (priority && (row.details.priority ?? 'none') !== priority) return false;
    if (!terms.length) return true;
    const index = searchKey([row.title, group, notes, ...labels, ...row.details.subtasks.map(step => step.title)].join(' '));
    return terms.every(term => index.includes(term));
  });
  const pending = visible.filter(row => !row.done && !row.archived).length;
  const manual = !compact && order === 'manual';
  if (order !== 'manual') {
    const compareTitle = new Intl.Collator(locale, { sensitivity: 'base', numeric: true }).compare;
    const rank = (task: Task) => task.details.priority ? priorities.indexOf(task.details.priority) : -1;
    visible.sort((a, b) => {
      if (order === 'created') return a.id - b.id;
      const result = order === 'priority' ? rank(b) - rank(a)
        : order === 'due' ? compareDueDate(a.details.due_on, b.details.due_on) : compareTitle(a.title, b.title);
      return result || a.id - b.id;
    });
  }
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const first = currentPage * pageSize;
  const rows = compact ? visible.slice(0, 4) : visible.slice(first, first + pageSize);
  const selectedRows = selecting ? visible.filter(task => checked.has(task.id) && !task.skipped) : [];
  const pageCandidates = rows.filter(task => !task.skipped);
  const pageChecked = pageCandidates.length > 0 && pageCandidates.every(task => checked.has(task.id));
  const batchLabel = tab === 'archived' ? t.restoreBatch : t.archiveBatch;
  function exitSelection() {
    setSelecting(false);
    setChecked(new Set());
  }
  function selectRows(ids: number[], value: boolean) {
    setChecked(previous => {
      const updated = new Set(previous);
      for (const id of ids) {
        if (value) updated.add(id);
        else updated.delete(id);
      }
      return updated;
    });
  }
  useLayoutEffect(() => {
    if (focusAfterMove.current === null) return;
    const control = list.current?.querySelector<HTMLButtonElement>(
      `[data-task-id="${focusAfterMove.current}"] .task-reorder button:not(:disabled)`,
    );
    control?.focus();
    focusAfterMove.current = null;
  }, [currentPage, moved]);

  function endDrag() {
    dragSource.current = null;
    setDrop(null);
  }

  async function move(id: number, anchor: Task, before: boolean, keyboard: boolean) {
    if (moving.current || id === anchor.id) return;
    const index = visible.findIndex(task => task.id === anchor.id);
    moving.current = true;
    try {
      if (!await send({ type: 'move_task', id, anchor: anchor.id, before })) return;
      if (keyboard) focusAfterMove.current = id;
      setPage(Math.floor(index / pageSize));
      setMoved(`${t.taskMoved} · ${visible.find(task => task.id === id)?.title ?? ''} (${index + 1})`);
    } finally { moving.current = false; }
  }

  function dropBefore(event: DragEvent<HTMLLIElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientY < bounds.top + bounds.height / 2;
  }
  const byTask = new Map<number, Session[]>();
  const shown = new Set(rows.map(task => task.id));
  if (!compact) for (const session of sessions) {
    if (session.task_id === null || session.phase !== 'focus' || !shown.has(session.task_id)) continue;
    const entries = byTask.get(session.task_id);
    if (entries) entries.push(session);
    else byTask.set(session.task_id, [session]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const details = {
      ...emptyDetails,
      planned_for: tab === 'today' ? today : null,
      project: projects.find(name => keyFor(name) === activeProject) ?? null,
      tags: tags.filter(name => keyFor(name) === activeTag),
      priority: priority && priority !== 'none' ? priority : null,
    };
    if (await send({ type: 'save_task', id: null, title, details })) setTitle('');
  }

  return <section className={'panel tasks-panel ' + (compact ? '' : 'wide-panel')} aria-label={t.tasks}>
    <div className="panel-head">
      {compact ? <h2>{t.tasks}</h2> : <div role="group" aria-label={t.tasks} className="segments">
        {(Object.entries(tabs) as [keyof typeof tabs, typeof Inbox][]).map(([value, Icon]) =>
          <button key={value} type="button" aria-pressed={tab === value} onClick={() => { exitSelection(); setEditing(null); setPage(0); setTab(value); }}>
            <Icon size={16} aria-hidden="true" />{t[value]}
          </button>)}
      </div>}
      <small>{pending} {pending === 1 ? t.pendingOne : t.pending}</small>
    </div>
    {!compact && <>
      <input ref={searchField} className="task-search" type="search" aria-label={t.search} placeholder={t.search} value={query} onChange={e => { setPage(0); setQuery(e.currentTarget.value); }} />
      <div className="fields task-filters">
        {projects.length > 0 && <label>{t.filterProject}<select value={activeProject} onChange={e => { setPage(0); setProject(e.currentTarget.value); }}>
          <option value="">{t.allProjects}</option>{projects.map(name => <option key={keyFor(name)} value={keyFor(name)}>{name}</option>)}
        </select></label>}
        {tags.length > 0 && <label>{t.filterTag}<select value={activeTag} onChange={e => { setPage(0); setTag(e.currentTarget.value); }}>
          <option value="">{t.allTags}</option>{tags.map(name => <option key={keyFor(name)} value={keyFor(name)}>{name}</option>)}
        </select></label>}
        <label>{t.priority}<select value={priority} onChange={event => { setPage(0); setPriority(event.currentTarget.value as typeof priority); }}>
          <option value="">{t.allPriorities}</option><option value="none">{t.noPriority}</option>
          {priorities.map(value => <option key={value} value={value}>{t[value]}</option>)}
        </select></label>
        <label>{t.taskOrder}<select value={order} onChange={event => {
          setEditing(null); setPage(0); void send({ type: 'set_task_order', order: event.currentTarget.value as TaskOrder });
        }}>
          <option value="created">{t.taskOrderDefault}</option><option value="due">{t.taskOrderDue}</option>
          <option value="priority">{t.taskOrderPriority}</option><option value="title">{t.taskOrderTitle}</option><option value="manual">{t.taskOrderManual}</option>
        </select></label>
      </div>
      {(query || activeProject || activeTag || priority) && <button type="button" className="text-button" onClick={() => {
        setQuery(''); setProject(''); setTag(''); setPriority(''); setPage(0); searchField.current?.focus();
      }}><X size={16} aria-hidden="true" />{t.clearTaskFilters}</button>}
      {(selecting || visible.some(task => !task.skipped)) && <div className="actions task-batch">
        <button type="button" aria-pressed={selecting} onClick={() => {
          if (selecting) exitSelection();
          else { setEditing(null); setSelecting(true); }
        }}><Check size={16} aria-hidden="true" />{t.selectTasks}</button>
        {selecting && <>
          <label className="check-line"><input type="checkbox" checked={pageChecked} disabled={!pageCandidates.length}
            onChange={event => selectRows(pageCandidates.map(task => task.id), event.currentTarget.checked)} />{t.selectPage}</label>
          <button type="button" className="primary" disabled={!selectedRows.length}
            onClick={() => setBatch(selectedRows)}><Archive size={16} aria-hidden="true" />{batchLabel}</button>
          <small role="status">{t.selectedTasks.replace('{count}', String(selectedRows.length))}</small>
        </>}
      </div>}
      {manual && !selecting && <p className="muted task-move-help">{t.taskMoveHelp}</p>}
      <span className="sr-only" role="status">{moved}</span>
    </>}
    {!rows.length && <p className="empty">{tab === 'today' && !search && !activeProject && !activeTag && !priority ? t.emptyToday : t.emptyTasks}</p>}
    <ul className="task-list" ref={list}>
      {rows.map((row, offset) => <li key={row.id} data-task-id={row.id} data-drop={drop?.id === row.id ? (drop.before ? 'before' : 'after') : undefined}
        onDragOver={manual && !selecting ? event => {
          if (dragSource.current === null || dragSource.current === row.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const before = dropBefore(event);
          if (drop?.id !== row.id || drop.before !== before) setDrop({ id: row.id, before });
        } : undefined}
        onDragLeave={manual && !selecting ? event => {
          if (drop?.id === row.id && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDrop(null);
        } : undefined}
        onDrop={manual && !selecting ? event => {
          const id = dragSource.current;
          if (id === null) return;
          event.preventDefault();
          endDrag();
          void move(id, row, dropBefore(event), false);
        } : undefined}>
        {editing === row.id ? <TaskEditor task={row} projects={projects} locale={locale} t={t} send={send} close={() => setEditing(null)} /> : <>
          <div className="task-row">
          {manual && !selecting && visible.length > 1 && <div className="task-reorder">
            <span className="task-grip" draggable aria-hidden="true" onDragStart={event => {
              dragSource.current = row.id;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', String(row.id));
            }} onDragEnd={endDrag}><GripVertical size={18} /></span>
            <button className="icon-button" type="button" disabled={first + offset === 0}
              title={t.taskMoveUp} aria-label={`${t.taskMoveUp} · ${row.title}`}
              onClick={() => void move(row.id, visible[first + offset - 1]!, true, true)}><ArrowUp size={16} aria-hidden="true" /></button>
            <button className="icon-button" type="button" disabled={first + offset + 1 >= visible.length}
              title={t.taskMoveDown} aria-label={`${t.taskMoveDown} · ${row.title}`}
              onClick={() => void move(row.id, visible[first + offset + 1]!, false, true)}><ArrowDown size={16} aria-hidden="true" /></button>
          </div>}
          <label className={row.done ? 'done' : ''}>
            <input type="checkbox" checked={selecting ? checked.has(row.id) : row.done} disabled={selecting ? row.skipped : row.archived}
              onChange={event => {
                if (selecting) selectRows([row.id], event.currentTarget.checked);
                else void send({ type: 'complete_task', id: row.id, done: event.currentTarget.checked });
              }} />
            <span>{row.title}</span>
          </label>
          {!selecting && !row.archived && !row.done && <button className="subtle small-button" aria-pressed={row.id === selected}
            onClick={() => void send({ type: 'select_task', id: row.id === selected ? null : row.id })}>
            {row.id === selected ? <Check size={15} aria-hidden="true" /> : <Target size={15} aria-hidden="true" />}
            {row.id === selected ? t.selected : t.chooseTask}
          </button>}
          {!compact && !selecting && <>
            {!row.archived && <button className="icon-button" aria-label={`${t.edit} ${row.title}`} title={t.edit} onClick={() => setEditing(row.id)}><Pencil size={16} aria-hidden="true" /></button>}
            {!row.skipped && <button className="icon-button" aria-label={`${row.archived ? t.restore : t.archive} ${row.title}`} title={row.archived ? t.restore : t.archive}
              onClick={() => void send({ type: 'archive_task', id: row.id, archived: !row.archived })}>{row.archived ? <RotateCcw size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}</button>}
            {!row.archived && !row.done && row.details.repeat && <button className="icon-button" title={t.skipOccurrence}
              aria-label={`${t.skipOccurrence} ${row.title}`} onClick={event => { event.currentTarget.focus(); setSkipping(row); }}><SkipForward size={16} aria-hidden="true" /></button>}
            {row.archived && <button className="icon-button" aria-label={`${t.deleteTask} ${row.title}`} title={t.deleteTask}
              onClick={event => {
                event.currentTarget.focus();
                setDeleting(row);
              }}><Trash2 size={16} aria-hidden="true" /></button>}
          </>}
          </div>
          {!compact && <TaskMetadata task={row} rows={byTask.get(row.id) ?? []} t={t} date={date} today={today} locale={locale} />}
        </>}
      </li>)}
    </ul>
    {!compact && (visible.length > 10 || pageSize !== 20) && <Pagination page={currentPage} pages={pages} t={t} size={pageSize}
      change={next => { setEditing(null); setPage(next); }} changeSize={size => { setEditing(null); setPage(0); setPageSize(size); }} />}
    {tab !== 'archived' && !selecting && <form className="task-form" onSubmit={submit}>
      <input required aria-label={t.addTask} placeholder={t.addTask} maxLength={160} value={title} onChange={e => setTitle(e.currentTarget.value)} />
      <button className="icon-button" aria-label={t.addTask} title={t.addTask}><Plus size={19} aria-hidden="true" /></button>
    </form>}
    {compact && open && visible.length > 4 && <button className="text-button" onClick={open}><ListTodo size={17} aria-hidden="true" />{t.fullTasks}</button>}
    {deleting && <Confirm title={`${t.deleteTask} · ${deleting.title}`} text={t.deleteTaskPrompt} t={t}
      onClose={() => setDeleting(null)} onAccept={() => void send({ type: 'delete_task', id: deleting.id }).then(ok => {
        if (ok) searchField.current?.focus();
      })} />}
    {batch && <Confirm title={batchLabel} t={t}
      text={<><p>{(tab === 'archived' ? t.restoreBatchConfirm : t.archiveBatchConfirm).replace('{count}', String(batch.length))}</p>
        <ul className="batch-review" tabIndex={0} aria-label={batchLabel}>{batch.map(task => <li key={task.id}>{task.title}</li>)}</ul></>}
      onClose={() => setBatch(null)} onAccept={() => void send({ type: 'archive_tasks', ids: batch.map(task => task.id), archived: tab !== 'archived' }).then(ok => {
        if (ok) { exitSelection(); searchField.current?.focus(); }
      })} />}
    {skipping && <Confirm title={skipping.title} text={t.skipOccurrencePrompt} t={t}
      onClose={() => setSkipping(null)} onAccept={() => void send({ type: 'skip_occurrence', id: skipping.id }).then(ok => {
        if (ok) searchField.current?.focus();
      })} />}
  </section>;
}

function compareDueDate(a: string | null, b: string | null) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

function TaskMetadata({ task, rows, t, date, today, locale }: { task: Task; rows: Session[]; t: Strings; date: Intl.DateTimeFormat; today: string; locale: Locale }) {
  const { planned_for: day, project, tags, estimate_minutes: estimate, due_on, priority, repeat, subtasks, notes } = task.details;
  const active = rows.reduce((sum, entry) => sum + entry.active, 0);
  const recent = [...rows].sort((a, b) => b.ended_utc - a.ended_utc).slice(0, 3);
  return <><div className="task-meta">
    {day && <span><CalendarDays size={14} aria-hidden="true" /><span className="sr-only">{t.taskDate} </span>
      <time dateTime={day}>{date.format(new Date(day + 'T00:00:00Z'))}</time></span>}
    {project && <span><Folder size={14} aria-hidden="true" /><span className="sr-only">{t.taskProject} </span>{project}</span>}
    {tags.map(tag => <span key={tag}><Tag size={14} aria-hidden="true" /><span className="sr-only">{t.taskTags} </span>{tag}</span>)}
    {estimate !== null && <span><Clock3 size={14} aria-hidden="true" /><span className="sr-only">{t.taskEstimate} </span>{estimate} {t.min}</span>}
    {due_on && <span className={!task.done && due_on <= today ? 'task-due' : undefined}><CalendarDays size={14} aria-hidden="true" />{!task.done && due_on < today ? t.overdue : due_on === today ? t.dueToday : t.dueDate}
      <time dateTime={due_on}>{date.format(new Date(due_on + 'T00:00:00Z'))}</time></span>}
    {priority && <span><Flag size={14} aria-hidden="true" />{t[priority]}</span>}
    {task.skipped ? <span><SkipForward size={14} aria-hidden="true" />{t.skipped}</span>
      : repeat && <span><Repeat2 size={14} aria-hidden="true" />{repeat === 'weekdays'
        ? Array.from({ length: 7 }, (_, day) => day).filter(day => task.details.repeat_days & (1 << day)).map(day => weekdayName(day, locale, 'short')).join(' · ')
        : t[repeatLabel[repeat]]}</span>}
    {subtasks.length > 0 && <span><ListTodo size={14} aria-hidden="true" />{t.subtasks} {subtasks.filter(step => step.done).length}/{subtasks.length}</span>}
  </div>
  {(notes || rows.length > 0 || estimate !== null) && <details className="task-details">
    <summary>{t.taskDetails}{(rows.length > 0 || estimate !== null) && ` · ${duration(active, t)}${estimate === null ? '' : ` / ${estimate} ${t.min}`}`}</summary>
    {notes && <p className="task-notes">{notes}</p>}
    {(rows.length > 0 || estimate !== null) && <p>{t.recordedFocus} {duration(active, t)}{estimate !== null && ` · ${t.taskEstimate} ${estimate} ${t.min}`}</p>}
    {recent.length > 0 && <ul aria-label={t.recentSessions}>{recent.map(row => <li key={row.id}>{date.format(row.ended_utc)} · {duration(row.active, t)}{row.manual && ` · ${t.manualFocus}`}</li>)}</ul>}
  </details>}</>;
}

function TaskEditor({ task, projects, locale, t, send, close }: {
  task: Task; projects: string[]; locale: Locale; t: Strings; send: Dispatch; close: () => void;
}) {
  const [tooMany, setTooMany] = useState(false);
  const [invalidRepeat, setInvalidRepeat] = useState<'repeatDateRequired' | 'pickRepeatDays'>();
  const [repeat, setRepeat] = useState<Repeat | null>(task.details.repeat);
  const [steps, setSteps] = useState(() => task.details.subtasks.map((step, key) => ({ ...step, key })));
  const nextKey = useRef(steps.length);
  const details = task.details;
  const changeStep = (key: number, change: Partial<Subtask>) => setSteps(items => items.map(item => item.key === key ? { ...item, ...change } : item));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const tags = String(fields.get('tags') ?? '').split(',').map(tag => tag.trim()).filter(Boolean);
    if (tags.length > 8 || tags.some(tag => [...tag].length > 32)) { setTooMany(true); return; }
    const estimate = fields.get('estimate');
    const planned_for = String(fields.get('day') || '') || null;
    const due_on = String(fields.get('due') || '') || null;
    const repeat_days = repeat === 'weekdays' ? fields.getAll('repeat-day').reduce((mask, day) => mask | (1 << Number(day)), 0) : 0;
    if (repeat && !planned_for && !due_on) { setInvalidRepeat('repeatDateRequired'); return; }
    if (repeat === 'weekdays' && repeat_days === 0) { setInvalidRepeat('pickRepeatDays'); return; }
    setInvalidRepeat(undefined);
    if (await send({
      type: 'save_task', id: task.id, title: String(fields.get('title') ?? ''),
      details: {
        project: String(fields.get('project') ?? '').trim() || null, tags,
        planned_for, due_on, repeat, repeat_days,
        priority: (fields.get('priority') || null) as Priority | null,
        notes: String(fields.get('notes') || '').trim() || null,
        subtasks: steps.map(({ title, done }) => ({ title, done })),
        estimate_minutes: estimate ? Number(estimate) : null,
      },
    })) close();
  }
  return <form className="task-editor" onSubmit={save}>
    <label>{t.taskTitle}<input autoFocus name="title" required maxLength={160} defaultValue={task.title} /></label>
    <div className="fields">
      <label>{t.taskDate}<input name="day" type="date" min="0001-01-01" max="9999-12-31" defaultValue={details.planned_for ?? ''} /></label>
      <label>{t.dueDate}<input name="due" type="date" min="0001-01-01" max="9999-12-31" defaultValue={details.due_on ?? ''} /></label>
      <label>{t.priority}<select name="priority" defaultValue={details.priority ?? ''}><option value="">{t.noPriority}</option>
        {priorities.map(value => <option key={value} value={value}>{t[value]}</option>)}</select></label>
      <label>{t.repeat}<select name="repeat" value={repeat ?? ''}
        onChange={event => setRepeat((event.currentTarget.value || null) as Repeat | null)}><option value="">{t.noRepeat}</option>
        {repeats.map(value => <option key={value} value={value}>{t[repeatLabel[value]]}</option>)}</select></label>
      <label>{t.taskEstimate}<input name="estimate" type="number" min={1} max={1440} defaultValue={details.estimate_minutes ?? ''} /></label>
      <label>{t.taskProject}<input name="project" maxLength={48} list="focivelo-task-projects" defaultValue={details.project ?? ''} /></label>
      <label>{t.taskTags}<input name="tags" aria-describedby="task-tags-help" maxLength={272} defaultValue={details.tags.join(', ')}
        onChange={() => setTooMany(false)} /></label>
      <datalist id="focivelo-task-projects">{projects.map(name => <option key={name} value={name} />)}</datalist>
    </div>
    {repeat === 'weekdays' && <fieldset className="weekday-picker">
      <legend>{t.repeatWeekdays}</legend>
      {Array.from({ length: 7 }, (_, day) => <label key={day} className="check-line">
        <input name="repeat-day" type="checkbox" value={day} defaultChecked={Boolean(details.repeat_days & (1 << day))}
          aria-label={weekdayName(day, locale, 'long')} />{weekdayName(day, locale, 'short')}
      </label>)}
    </fieldset>}
    <label>{t.notes}<textarea name="notes" maxLength={2000} rows={3} defaultValue={details.notes ?? ''} /></label>
    <fieldset className="subtask-editor">
      <legend>{t.subtasks}</legend>
      {steps.map((step, index) => <div className="task-row" key={step.key}>
        <input type="checkbox" aria-label={`${t.doneSubtask} ${index + 1}`} checked={step.done}
          onChange={event => changeStep(step.key, { done: event.currentTarget.checked })} />
        <input type="text" required pattern={'.*\\S.*'} maxLength={160} aria-label={`${t.subtasks} ${index + 1}`} value={step.title}
          onChange={event => changeStep(step.key, { title: event.currentTarget.value })} />
        <button type="button" className="icon-button" aria-label={`${t.removeSubtask} ${index + 1}`}
          onClick={() => setSteps(items => items.filter(item => item.key !== step.key))}><Trash2 size={16} aria-hidden="true" /></button>
      </div>)}
      <button type="button" disabled={steps.length >= 30} onClick={() => {
        const key = nextKey.current++;
        setSteps(items => [...items, { key, title: '', done: false }]);
      }}><Plus size={16} aria-hidden="true" />{t.addSubtask}</button>
    </fieldset>
    <small id="task-tags-help">{t.tagsHelp}</small>
    {tooMany && <p className="error" role="alert">{t.tagsLimit}</p>}
    {invalidRepeat && <p className="error" role="alert">{t[invalidRepeat]}</p>}
    <div className="actions">
      <button type="submit" className="primary"><Save size={17} aria-hidden="true" />{t.save}</button>
      <button type="button" onClick={close}><X size={16} aria-hidden="true" />{t.cancel}</button>
    </div>
  </form>;
}
