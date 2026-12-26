import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '../../../packages/ui/styles.css';
import type { Action, AppPort, ShellCommand } from '../../../packages/contracts';
import { Workspace } from '../../../packages/ui/Workspace';
import { WebRuntime } from './runtime';

function WebApp() {
  const [current, setCurrent] = useState<AppPort['current']>(null);
  const [error, setError] = useState('');
  const handle = useRef<WebRuntime | null>(null);

  useEffect(() => {
    const runtime = new WebRuntime(setCurrent, setError);
    handle.current = runtime;
    const visible = () => { if (!document.hidden) void runtime.refresh(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', visible);
    void runtime.refresh();
    return () => {
      handle.current = null;
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', visible);
      runtime.close();
    };
  }, []);

  const send = useCallback((action: Action) => handle.current?.send(action) ?? Promise.resolve(false), []);
  const restore = useCallback((input: string, revision: number) =>
    handle.current?.restore(input, revision) ?? Promise.resolve(false), []);
  const refresh = useCallback(async () => { await handle.current?.refresh(); }, []);
  const command = useCallback(async (name: ShellCommand) => {
    try {
      return name === 'export_data' ? handle.current?.exportBackup() : undefined;
    } catch {
      setError('storage');
      return undefined;
    }
  }, []);
  return <Workspace mode="web" port={{ current, error, send, restore, refresh, command }} />;
}

const target = document.getElementById('root');
if (target) createRoot(target).render(<WebApp />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
