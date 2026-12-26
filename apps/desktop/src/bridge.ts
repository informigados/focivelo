import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, AppPort, ProjectLink, ShellCommand, Snapshot, UpdateAvailability } from '../../../packages/contracts';

type TimedSnapshot = { view: Snapshot; at: number };
const updates: AppPort['updates'] = {
  check: () => invoke<UpdateAvailability>('check_update'),
  install: version => invoke<void>('install_update', { version }),
};

export function useDesktop() {
  const [current, setCurrent] = useState<TimedSnapshot | null>(null);
  const [error, setError] = useState('');
  const [widgetClosed, setWidgetClosed] = useState(0);
  const latest = useRef(-1);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const update = useCallback((view: Snapshot, at: number) => {
    if (view.data.revision < latest.current) return;
    latest.current = view.data.revision;
    setCurrent(prev => prev && prev.view.data.revision === view.data.revision && prev.at > at ? prev : { view, at });
  }, []);
  const refresh = useCallback(async () => {
    const at = performance.now();
    try { update(await invoke<Snapshot>('get_snapshot'), at); }
    catch { setError('storage'); }
  }, [update]);

  useEffect(() => {
    let active = true;
    const dispose: (() => void)[] = [];
    const register = (unlisten: () => void) => { if (active) dispose.push(unlisten); else unlisten(); };
    refresh();
    listen('state-changed', () => { if (active) void refresh(); })
      .then(unlisten => {
        register(unlisten);
        if (active) void refresh();
      })
      .catch(() => setError('storage'));
    listen('notification-failed', () => { if (active) setError('notification'); })
      .then(register).catch(() => {});
    listen('widget-settings-failed', () => { if (active) setError('widget_platform'); })
      .then(register).catch(() => {});
    listen('widget-closed', () => { if (active) setWidgetClosed(value => value + 1); })
      .then(register).catch(() => {});
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      active = false;
      dispose.forEach(unlisten => unlisten());
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  const mutate = useCallback((run: () => Promise<Snapshot>) => {
    const pending = queue.current.then(async () => {
      setError('');
      const at = performance.now();
      try {
        update(await run(), at);
        return true;
      } catch (err) {
        setError(typeof err === 'string' ? err : 'invalid');
        await refresh();
        return false;
      }
    });
    queue.current = pending;
    return pending;
  }, [refresh, update]);
  const send = useCallback((action: Action) =>
    mutate(() => invoke<Snapshot>('dispatch', { action, revision: latest.current })), [mutate]);
  const restore = useCallback((input: string, revision: number) =>
    mutate(() => invoke<Snapshot>('restore_backup', { input, revision })), [mutate]);

  const command = useCallback(async (name: ShellCommand) => {
    setError('');
    try {
      if (name === 'export_data') return await invoke<string>(name);
      await invoke(name);
      return true;
    }
    catch (err) { setError(typeof err === 'string' ? err : 'invalid'); return undefined; }
  }, []);

  const loginStartup = useCallback((enabled?: boolean) => invoke<boolean | null>('login_startup', { enabled }), []);
  const openProjectLink = useCallback((destination: ProjectLink) => invoke<void>('open_project_link', { destination }), []);
  return { current, send, error, refresh, command, restore, widgetClosed, loginStartup, openProjectLink, updates };
}

