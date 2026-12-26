import { Download, ExternalLink, RefreshCw } from 'lucide-react';
import { useRef, useState, type MouseEvent } from 'react';
import { version } from '../../package.json';
import type { AppPort, UpdateAvailability } from '../contracts';
import type { Strings } from '../i18n';

const latestRelease = 'https://github.com/informigados/focivelo/releases/latest';

export function UpdateSettings({ t, updates, ready, openReleases }: {
  t: Strings; updates: AppPort['updates']; ready: boolean; openReleases: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const [result, setResult] = useState<UpdateAvailability>();
  const [busy, setBusy] = useState<'check' | 'install' | null>(null);
  const [error, setError] = useState<'check' | 'install' | 'changed' | 'timer' | null>(null);
  const pending = useRef(false);

  async function run(action: 'check' | 'install') {
    if (!updates || pending.current) return;
    pending.current = true;
    setBusy(action);
    setError(null);
    try {
      if (action === 'check') {
        setResult(undefined);
        setResult(await updates.check());
      } else if (result?.status === 'available' && result.automatic && ready) {
        await updates.install(result.version);
      }
    } catch (failure) {
      if (failure === 'update_changed') {
        setResult(undefined);
        setError('changed');
      } else if (failure === 'update_timer_busy') {
        setError('timer');
      } else {
        setError(action);
      }
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const available = result?.status === 'available' ? result : undefined;
  const status = busy === 'check' ? t.updateChecking : busy === 'install' ? t.updateInstalling
    : available ? t.updateFound.replace('{version}', available.version)
    : result?.status === 'current' ? t.updateCurrent
    : result?.status === 'manual' ? t.updateManual : '';
  const failure = error === 'check' ? t.updateCheckFailed : error === 'install' ? t.updateInstallFailed
    : error === 'changed' ? t.updateChanged : error === 'timer' ? t.updateTimerBusy : '';

  return <section className="panel wide-panel wide-span update-panel">
    <h2 id="more-updates" tabIndex={-1}>{t.updates}</h2>
    <p className="muted">{t.versionLabel} {version} · {updates ? t.updateHelp : t.updateWeb}</p>
    {status && <p className="notice" role="status">{status}</p>}
    {failure && <p className="notice error" role="alert">{failure}</p>}
    {available && <p className="muted" id="update-action-help">{available.automatic
      ? ready ? t.updateRestart : t.updateTimerBusy
      : t.updateManual}</p>}
    <div className="actions">
      {available?.automatic && <button className="primary" type="button" disabled={Boolean(busy) || !ready}
        aria-describedby="update-action-help" onClick={() => void run('install')}>
        <Download size={17} aria-hidden="true" />{t.updateInstall}
      </button>}
      {updates && <button type="button" disabled={Boolean(busy)} onClick={() => void run('check')}>
        <RefreshCw size={17} aria-hidden="true" />{t.updateCheck}
      </button>}
      <a className="project-link" href={latestRelease} target="_blank" rel="noopener noreferrer" onClick={openReleases}>
        <ExternalLink size={16} aria-hidden="true" />{t.updateReleases}
      </a>
    </div>
  </section>;
}
