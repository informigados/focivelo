import init, { BrowserEngine } from './pkg/focus_core';
import { openStorage, readState, writeState } from './storage';
import type { Action, AppPort, Snapshot } from '../../../packages/contracts';

type Stamp = [mono: number, utc: number];
const stamp = (): Stamp => [performance.now(), Date.now()];

export class WebRuntime {
  private db?: IDBDatabase;
  private engine?: BrowserEngine;
  private wake?: number;
  private release?: () => void;
  private connecting = false;
  private disposed = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private publish: (snapshot: AppPort['current']) => void,
    private report: (error: string) => void,
  ) {}

  async refresh() {
    if (this.disposed) return;
    if (this.engine) {
      await this.run(async () => {
        const now = stamp();
        await this.reconcile(now);
        this.notify(now);
      });
      return;
    }
    if (this.connecting) return;
    if (!navigator.locks || !window.indexedDB || !window.isSecureContext) {
      this.report('web_support');
      return;
    }
    this.connecting = true;
    this.report('');
    // The browser releases the lock when the document closes.
    void navigator.locks.request('focivelo-runtime', { ifAvailable: true }, async lock => {
      if (this.disposed) return;
      if (!lock) {
        this.report('web_lock');
        return;
      }
      try {
        await init();
        this.db = await openStorage();
        const stored = await readState(this.db);
        const engine = new BrowserEngine(stored);
        this.engine = engine;
        if (stored) await writeState(this.db, engine.checkpoint());
        if (this.disposed) return;
        this.notify(stamp());
        this.schedule();
        await new Promise<void>(resolve => { this.release = resolve; });
      } catch (error) {
        if (!this.disposed) this.report(this.message(error));
      } finally {
        this.engine?.free();
        this.engine = undefined;
        this.db?.close();
        this.db = undefined;
      }
    }).catch(error => {
      if (!this.disposed) this.report(this.message(error));
    }).finally(() => { this.connecting = false; });
  }

  send(action: Action) {
    return this.run(async () => {
      const now = stamp();
      await this.reconcile(now);
      await this.commit(engine => engine.dispatch(JSON.stringify(action), engine.revision(), ...now));
      this.notify(now);
    });
  }

  restore(input: string, revision: number) {
    return this.run(async () => {
      const now = stamp();
      await this.reconcile(now);
      await this.commit(engine => engine.replace(input, revision));
      this.notify(now);
    });
  }

  exportBackup() {
    return this.engine?.export_backup();
  }

  close() {
    this.disposed = true;
    window.clearTimeout(this.wake);
    void this.queue.finally(() => this.release?.());
  }

  private run(job: () => Promise<void>, reportSuccess = true) {
    const pending = this.queue.then(async () => {
      if (!this.engine || this.disposed) return false;
      if (reportSuccess) this.report('');
      try {
        await job();
        this.schedule();
        return true;
      } catch (error) {
        this.report(this.message(error));
        this.schedule(2000);
        return false;
      }
    });
    this.queue = pending;
    return pending;
  }

  private async reconcile(now: Stamp) {
    const engine = this.engine;
    if (!engine) return;
    if (engine.needs_transition(...now)) {
      await this.commit(candidate => candidate.tick(...now));
      this.notify(now);
    } else engine.tick(...now);
  }

  private async commit(apply: (candidate: BrowserEngine) => void) {
    if (!this.engine || !this.db) throw 'storage';
    const previous = this.engine;
    const candidate = previous.fork();
    try {
      apply(candidate);
      await writeState(this.db, candidate.checkpoint());
    } catch (error) {
      candidate.free();
      throw error;
    }
    this.engine = candidate;
    previous.free();
  }

  private notify(now: Stamp) {
    if (!this.engine || this.disposed) return;
    const view = JSON.parse(this.engine.snapshot(...now)) as Snapshot;
    this.publish({ view, at: now[0] });
  }

  private schedule(retry?: number) {
    window.clearTimeout(this.wake);
    const delay = retry ?? this.engine?.wake_after(...stamp());
    if (delay === undefined || this.disposed) return;
    this.wake = window.setTimeout(() => {
      void this.run(() => this.reconcile(stamp()), false);
    }, delay);
  }

  private message(error: unknown) {
    return typeof error === 'string' ? error : 'storage';
  }
}
