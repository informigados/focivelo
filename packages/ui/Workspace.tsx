import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Activity, BarChart3, CheckSquare, CircleHelp, Clock3, CornerDownRight, Expand, ExternalLink, HardDrive, Maximize, Minimize, Moon, PanelTop, RotateCw, Settings2, Shrink, Sun } from 'lucide-react';
import type { AppPort, ShellMode } from '../contracts';
import { strings } from '../i18n';
import { Daily, History, WeekBars } from './History';
import { DailyProgress, Rhythm } from './Rhythm';
import { MiniTimer, Timer } from './Timer';
import { Tasks } from './Tasks';
import { DataControls } from './DataControls';
import { dayOffset, download, exportSessions } from './format';
import { Statistics } from './Statistics';
import { Settings } from './Settings';
import { More } from './More';
import { WidgetSettings } from './Widgets';
import { useBackground } from './background';
import { useSounds } from './sounds';

const pages = { focus: Clock3, tasks: CheckSquare, rhythm: Activity, stats: BarChart3, widgets: PanelTop, settings: Settings2, more: CircleHelp };
type Page = keyof typeof pages;

function usePreferenceQuery(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const sync = () => setMatches(media.matches);
    media.addEventListener('change', sync);
    sync();
    return () => media.removeEventListener('change', sync);
  }, [query]);
  return matches;
}

export function Workspace({ port, mode }: { port: AppPort; mode: ShellMode }) {
  const { current, send, error, refresh, command, restore, widgetClosed } = port;
  const widget = mode === 'widget';
  const web = mode === 'web';
  const background = useBackground(!widget && current !== null);
  const sounds = useSounds(!widget && current !== null, current);
  const [page, setPage] = useState<Page>('focus');
  const [footerLinkError, setFooterLinkError] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenPending = useRef(false);
  const systemDark = usePreferenceQuery('(prefers-color-scheme: dark)');
  const systemContrast = usePreferenceQuery('(prefers-contrast: more)');
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPage = useRef(page);
  const focusModeButton = useRef<HTMLButtonElement>(null);
  const widgetOpener = useRef<HTMLButtonElement>(null);
  const view = current?.view;
  const data = view?.data;
  const preferences = data?.preferences;
  const theme = preferences?.theme ?? 'system';
  const dark = theme === 'system' ? systemDark : theme === 'dark';
  const appearance = preferences?.appearance;
  const contrast = appearance?.contrast ?? 'system';
  const highContrast = contrast === 'high' || (contrast === 'system' && systemContrast);
  const locale = preferences?.locale ?? 'pt-BR';
  const t = strings(locale);

  const changeFullscreen = useCallback(async (enabled: boolean) => {
    if (fullscreenPending.current) return false;
    fullscreenPending.current = true;
    try {
      const changed = await command(enabled ? 'enter_fullscreen' : 'leave_fullscreen');
      if (changed !== true) return false;
      setFullscreen(enabled);
      return true;
    } finally {
      fullscreenPending.current = false;
    }
  }, [command]);

  const leaveFocus = useCallback(async () => {
    if (fullscreenPending.current) return;
    if (fullscreen && !await changeFullscreen(false)) return;
    setImmersive(false);
    requestAnimationFrame(() => focusModeButton.current?.focus());
  }, [changeFullscreen, fullscreen]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.motion = preferences?.reduce_motion ? 'reduce' : 'system';
    root.dataset.contrast = highContrast ? 'high' : 'standard';
    root.dataset.textScale = appearance?.text_scale ?? 'normal';
    root.dataset.backdrop = appearance?.backdrop ?? 'plain';
    root.dataset.shell = mode;
    root.dataset.counter = appearance?.counter_effect ?? 'sweep';
    root.lang = locale;
    const background = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  }, [appearance, dark, highContrast, locale, mode, preferences?.reduce_motion]);

  useLayoutEffect(() => {
    if (previousPage.current !== page) heading.current?.focus();
    previousPage.current = page;
  }, [page]);

  useEffect(() => {
    if (!widgetClosed || !widgetOpener.current) return;
    const origin = widgetOpener.current;
    widgetOpener.current = null;
    (origin.isConnected ? origin : heading.current)?.focus();
  }, [widgetClosed]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        if (widget) void command('close_widget');
        else if (immersive && !event.repeat && !fullscreenPending.current) {
          if (fullscreen) void changeFullscreen(false);
          else void leaveFocus();
        }
        return;
      }
      if (!appearance?.timer_shortcut || event.code !== 'Space' || event.repeat || event.shiftKey ||
          event.altKey || event.ctrlKey || event.metaKey || (!widget && page !== 'focus') ||
          (event.target instanceof Element && event.target.closest('input,button,select,textarea,a,summary,[contenteditable]'))) return;
      if (!data) return;
      event.preventDefault();
      void send({ type: data.timer.status === 'running' ? 'pause' : 'start' });
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [appearance?.timer_shortcut, changeFullscreen, command, data, fullscreen, immersive, leaveFocus, page, send, widget]);

  const errorMessage = ({
    stale: t.stale, storage: t.storageError, busy: t.finishFirst, notification: t.notificationError,
    update_busy: t.updateInstalling,
    backup_invalid: t.backupInvalid, backup_size: t.backupSize, backup_version: t.backupVersion,
    web_lock: t.webLock, web_support: t.webSupport,
    window: t.widgetWindowError, widget_platform: t.widgetPlatform, fullscreen: t.fullscreenError,
  } as Record<string, string>)[error] ?? t.error;
  const notice = error && <p className="notice error" role="alert">{errorMessage}</p>;
  if (!current || !view || !data || !preferences) return <main className="loading">
    <img src="/brand/icone-app.svg" width={64} height={64} alt="Focivelo" />
    {error ? <>{notice}<button onClick={() => void refresh()}><RotateCw size={17} aria-hidden="true" />{t.retry}</button></> : <p role="status">{t.loading}</p>}
  </main>;
  if (widget) return <MiniTimer view={view} at={current.at} t={t} send={send} notice={notice}
    close={() => void command('close_widget')} />;

  const rows = data.sessions ?? [];
  const today = rows.filter(row => row.ended_utc >= +dayOffset(0) && row.ended_utc < +dayOffset(1));
  const openWidget = (event: MouseEvent<HTMLButtonElement>) => {
    widgetOpener.current = event.currentTarget;
    void command('open_widget');
  };
  const go = (next: Page) => {
    if (next === page) heading.current?.focus();
    setPage(next);
    setImmersive(false);
  };
  const exportJson = async () => {
    const json = await command('export_data');
    if (typeof json === 'string') download('focivelo.json', json, 'application/json');
  };

  return <div className={`shell${immersive ? ' immersive' : ''}`}>
    {appearance?.backdrop === 'custom' && background.url && !highContrast &&
      <img className="workspace-background" src={background.url} alt="" />}
    <a className="skip-link" href="#content"><CornerDownRight size={17} aria-hidden="true" />{t.skip}</a>
    {!immersive && <aside className="sidebar">
      <img className="logo" src={`/brand/logo-fundo-${dark ? 'escuro' : 'claro'}.svg`} width="156" height="44" alt="Focivelo" />
      <nav aria-label={t.navigation}>
        {(Object.entries(pages) as [Page, typeof Clock3][]).filter(([key]) => !web || key !== 'widgets').map(([key, Icon]) => <button type="button" key={key} data-page={key}
          data-section-active={key === 'more' && (page === 'stats' || page === 'widgets' || page === 'settings') || undefined}
          aria-current={key === page ? 'page' : undefined} onClick={() => go(key)}><Icon size={20} aria-hidden="true" /><span>{t[key]}</span></button>)}
      </nav>
      <div className="sidebar-foot"><HardDrive size={16} aria-hidden="true" />{t.local}</div>
    </aside>}
    <main id="content" className="workspace" tabIndex={-1}>
      <header className="top">
        <h1 ref={heading} tabIndex={-1}>{page === 'focus' && !immersive ? t.focusTitle : immersive ? t.immersive : t[page]}</h1>
        <div className="top-actions">
          {!immersive && <button className="icon-button" aria-label={t.theme} title={t.theme}
            onClick={() => void send({ type: 'set_theme', theme: dark ? 'light' : 'dark' })}>{dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}</button>}
          {!immersive && !web && <button className="icon-button" aria-label={t.openWidget} title={t.openWidget} onClick={openWidget}><PanelTop size={19} aria-hidden="true" /></button>}
          {immersive && !web && <button className="icon-button" aria-label={fullscreen ? t.exitFullscreen : t.fullscreen}
            title={fullscreen ? t.exitFullscreen : t.fullscreen} onClick={() => void changeFullscreen(!fullscreen)}>
            {fullscreen ? <Shrink size={17} aria-hidden="true" /> : <Expand size={17} aria-hidden="true" />}
          </button>}
          {page === 'focus' && <button ref={focusModeButton} className="icon-button" aria-label={immersive ? t.leaveImmersive : t.immersive} title={immersive ? t.leaveImmersive : t.immersive}
            onClick={() => immersive ? void leaveFocus() : setImmersive(true)}>{immersive ? <Minimize size={17} aria-hidden="true" /> : <Maximize size={17} aria-hidden="true" />}</button>}
        </div>
      </header>
      {notice}
      <div className={`page-content page-${page}`}>
      {page === 'focus' && <div className="focus-layout">
        <Timer view={view} at={current.at} t={t} send={send} immersive={immersive} />
        {!immersive && <div className="context-column">
          <section className="panel"><div className="panel-head"><h2>{t.today}</h2>
            <button className="icon-button quiet" aria-label={t.stats} title={t.stats} onClick={() => go('stats')}><BarChart3 size={18} aria-hidden="true" /></button>
          </div><Daily rows={today} t={t} />
          {preferences.daily_goal && <div className="focus-goal">
            <button type="button" className="text-button" onClick={() => go('rhythm')}><Activity size={16} aria-hidden="true" />{t.dailyGoal}</button>
            <DailyProgress goal={preferences.daily_goal} rows={today} t={t} />
          </div>}</section>
          <Tasks tasks={data.tasks} selected={data.selected} t={t} locale={locale} send={send} order={preferences.task_order} compact open={() => go('tasks')} />
          <section className="panel">
            <div className="panel-head"><h2>{t.rhythm}</h2>
              <button className="icon-button quiet" aria-label={t.openRhythm} title={t.openRhythm} onClick={() => go('rhythm')}><Activity size={18} aria-hidden="true" /></button>
            </div>
            <p className="muted chart-label">{t.weekly}</p><WeekBars rows={rows} locale={locale} t={t} />
          </section>
        </div>}
      </div>}
      {page === 'tasks' && <Tasks tasks={data.tasks} sessions={rows} selected={data.selected} t={t} locale={locale} send={send} order={preferences.task_order} />}
      {page === 'rhythm' && <><Rhythm view={view} send={send} t={t} locale={locale} /><History rows={rows.filter(row => row.context === data.context)} tasks={data.tasks} locale={locale} send={send} t={t} /></>}
      {page === 'stats' && <Statistics rows={rows} tasks={data.tasks} locale={locale} send={send} t={t} />}
      {page === 'widgets' && <WidgetSettings preferences={preferences.widget} t={t} send={send} open={openWidget} />}
      {page === 'settings' && <>
        <Settings web={web} view={view} t={t} send={send} background={background} loginStartup={port.loginStartup} sounds={sounds} />
        <DataControls view={view} t={t} exportJson={exportJson} exportCsv={() => exportSessions(rows)} restore={restore} />
      </>}
      {page === 'more' && <>
        <div className="actions compact-navigation">
          <button onClick={() => go('stats')}><BarChart3 size={17} aria-hidden="true" />{t.stats}</button>
          {!web && <button onClick={() => go('widgets')}><PanelTop size={17} aria-hidden="true" />{t.widgets}</button>}
          <button onClick={() => go('settings')}><Settings2 size={17} aria-hidden="true" />{t.settings}</button>
        </div>
        <More t={t} web={web} shortcuts={preferences.appearance.timer_shortcut} openProjectLink={port.openProjectLink}
          updates={port.updates} ready={data.timer.status === 'ready'} view={view} send={send} />
      </>}
      </div>
    </main>
    {!immersive && <footer className="workspace-footer">
      <p>{new Date().getFullYear()} © Focivelo - {t.footerTagline}</p>
      <p>{t.footerRights}</p>
      <p>{t.footerCredit}{' '}<a href="https://informigados.com.br/" target="_blank" rel="noopener noreferrer" onClick={event => {
        if (!port.openProjectLink) return;
        event.preventDefault();
        setFooterLinkError(false);
        void port.openProjectLink('studio').catch(() => setFooterLinkError(true));
      }}>INformigados<ExternalLink size={13} aria-hidden="true" /></a>.</p>
      {footerLinkError && <p role="alert">{t.projectLinkError}</p>}
    </footer>}
  </div>;
}
