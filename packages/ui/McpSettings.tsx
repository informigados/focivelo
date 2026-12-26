import { Download, FileCheck2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Dispatch, ProposedTaskChange, Snapshot } from '../contracts';
import type { Strings } from '../i18n';
import { dayOffset, download } from './format';
import { Confirm } from './Timer';

type Proposal = { revision: number; change: ProposedTaskChange };

function readProposal(raw: string): Proposal {
  const value = JSON.parse(raw);
  if (value?.format !== 'focivelo-mcp-proposal' || value.version !== 1
    || !Number.isSafeInteger(value.revision) || value.revision < 0) throw new Error();
  const { change } = value;
  const validTitle = (title: unknown): title is string => typeof title === 'string'
    && title === title.trim() && !!title && [...title].length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(title);
  const revision = Number(value.revision);
  if (change?.operation === 'create' && validTitle(change.title)) {
    return { revision, change: { operation: 'create', title: change.title } };
  }
  if (!Number.isSafeInteger(change?.id) || change.id < 1 || !validTitle(change.expected_title)) throw new Error();
  const target = { id: Number(change.id), expected_title: change.expected_title };
  if (change.operation === 'rename' && validTitle(change.title)) {
    return { revision, change: { operation: 'rename', ...target, title: change.title } };
  }
  if (change.operation === 'complete') return { revision, change: { operation: 'complete', ...target } };
  throw new Error();
}

function exportSnapshot(data: Snapshot['data'], includeNotes: boolean) {
  const now = new Date();
  const from = +dayOffset(-89, now);
  const projects = new Map<string | null, { project: string | null; timed_ms: number; manual_ms: number }>();
  for (const row of data.sessions ?? []) {
    if (row.phase !== 'focus' || row.uncertain || row.ended_utc < from || row.ended_utc > +now) continue;
    const project = row.attribution?.project ?? null;
    const key = project?.toLowerCase() ?? null;
    const total = projects.get(key) ?? { project, timed_ms: 0, manual_ms: 0 };
    if (row.manual) total.manual_ms += row.active;
    else total.timed_ms += row.active;
    projects.set(key, total);
  }
  download('focivelo-mcp.json', JSON.stringify({
    format: 'focivelo-mcp-snapshot', version: 1, revision: data.revision, exported_utc: +now,
    tasks: data.tasks.map(({ id, title, done, archived, skipped, details: { notes, ...details } }) =>
      ({ id, title, done, archived, skipped, ...details, ...(includeNotes ? { notes } : {}) })),
    focus: { from_utc: from, through_utc: +now, projects: [...projects.values()] },
  }, null, 2), 'application/json');
}

export function McpSettings({ view, send, t }: { view: Snapshot; send: Dispatch; t: Strings }) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [notice, setNotice] = useState<'proposalError' | 'proposalStale' | 'proposalApplied' | null>(null);
  const change = proposal?.change;
  return <section className="panel wide-panel wide-span mcp-panel">
    <h2 id="more-mcp" tabIndex={-1}>{t.integration}</h2>
    <p>{t.integrationHelp}</p><p className="muted">{t.integrationPrivacy}</p>
    <label className="check-line"><input type="checkbox" checked={includeNotes}
      onChange={event => setIncludeNotes(event.currentTarget.checked)} />{t.includeNotes}</label>
    <div className="actions">
      <button type="button" onClick={() => exportSnapshot(view.data, includeNotes)}><Download size={17} aria-hidden="true" />{t.exportMcp}</button>
      <button type="button" onClick={() => input.current?.click()}><FileCheck2 size={17} aria-hidden="true" />{t.importProposal}</button>
    </div>
    <input hidden ref={input} type="file" accept=".json,application/json" onChange={async event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file || pending.current) return;
      setNotice(null);
      try {
        if (file.size > 8192) throw new Error();
        const parsed = readProposal(await file.text());
        if (parsed.revision !== view.data.revision) { setNotice('proposalStale'); return; }
        setProposal(parsed);
      } catch { setNotice('proposalError'); }
    }} />
    {notice && <p role={notice === 'proposalApplied' ? 'status' : 'alert'}>{t[notice]}</p>}
    {proposal && change && <Confirm t={t}
      title={change.operation === 'create' ? t.proposalCreate : change.operation === 'rename' ? t.proposalRename : t.proposalComplete}
      text={change.operation === 'rename' ? change.expected_title + ' → ' + change.title
        : change.operation === 'create' ? change.title : change.expected_title}
      onClose={() => setProposal(null)} onAccept={async () => {
        if (pending.current) return;
        if (proposal.revision !== view.data.revision) { setNotice('proposalStale'); return; }
        pending.current = true;
        try {
          const ok = await send({ type: 'apply_task_proposal', ...proposal });
          if (ok) setNotice('proposalApplied');
        } finally { pending.current = false; }
      }} />}
  </section>;
}
