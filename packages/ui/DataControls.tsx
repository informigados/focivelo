import { useRef, useState, type ChangeEvent } from 'react';
import { FileDown, FileSpreadsheet, FileUp } from 'lucide-react';
import type { Snapshot } from '../contracts';
import type { Strings } from '../i18n';
import { Confirm } from './Timer';

type Props = {
  view: Snapshot;
  t: Strings;
  exportJson: () => void;
  exportCsv: () => void;
  restore: (input: string, revision: number) => Promise<boolean>;
};

export function DataControls({ view, t, exportJson, exportCsv, restore }: Props) {
  const chooser = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: File; revision: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'done' | 'size' | 'read' | null>(null);
  const ready = view.data.timer.status === 'ready';

  function select(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      setStatus('size');
      return;
    }
    setPending({ file, revision: view.data.revision });
    setStatus(null);
  }

  async function apply(selection: NonNullable<typeof pending>) {
    setBusy(true);
    try {
      if (await restore(await selection.file.text(), selection.revision)) setStatus('done');
    } catch {
      setStatus('read');
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel wide-panel">
    <h2 id="settings-data" tabIndex={-1}>{t.dataPrivacy}</h2><p className="muted">{t.privacy}</p>
    <input ref={chooser} type="file" hidden accept=".json,application/json" aria-label={t.restoreBackup} onChange={select} />
    <div className="actions">
      <button type="button" onClick={exportJson}><FileDown size={17} aria-hidden="true" />{t.exportJson}</button>
      <button type="button" onClick={exportCsv}><FileSpreadsheet size={17} aria-hidden="true" />{t.exportCsv}</button>
      <button type="button" disabled={!ready || busy} onClick={() => chooser.current?.click()}><FileUp size={17} aria-hidden="true" />{t.restoreBackup}</button>
    </div>
    {!ready && <p className="muted">{t.finishFirst}</p>}
    {busy && <p role="status">{t.restoring}</p>}
    {status === 'done' && <p role="status">{t.backupDone}</p>}
    {status === 'size' && <p role="alert">{t.backupSize}</p>}
    {status === 'read' && <p role="alert">{t.backupRead}</p>}
    {pending && <Confirm title={t.restoreBackup} text={t.backupPrompt} t={t}
      onClose={() => setPending(null)} onAccept={() => void apply(pending)} />}
  </section>;
}
