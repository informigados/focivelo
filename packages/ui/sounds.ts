import { useEffect, useRef, useState } from 'react';
import type { AppPort } from '../contracts';
import { nextCue, type Cue, type CueSample } from './soundCues';

type Clip = { bytes: ArrayBuffer; name: string; enabled: boolean };
type Preferences = { muted: boolean; volume: number; clips: Partial<Record<Cue, Clip>> };
const defaults: Preferences = { muted: true, volume: 40, clips: {} };
const preferenceKey = 'preferences';

function validateWave(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const tag = (offset: number) => String.fromCharCode(...new Uint8Array(bytes, offset, 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || view.getUint32(4, true) + 8 !== bytes.byteLength) throw 'format';
  let rate = 0;
  let dataSize = 0;
  for (let offset = 12; offset + 8 <= bytes.byteLength;) {
    const chunk = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + size > bytes.byteLength) throw 'format';
    if (chunk === 'fmt ') {
      if (size < 16 || view.getUint16(start, true) !== 1) throw 'format';
      const channels = view.getUint16(start + 2, true);
      const samplesPerSecond = view.getUint32(start + 4, true);
      const bits = view.getUint16(start + 14, true);
      if (channels < 1 || channels > 2 || samplesPerSecond < 8000 || samplesPerSecond > 96_000 ||
          ![8, 16, 24, 32].includes(bits)) throw 'format';
      rate = samplesPerSecond * channels * bits / 8;
      if (view.getUint32(start + 8, true) !== rate || view.getUint16(start + 12, true) !== channels * bits / 8) throw 'format';
    } else if (chunk === 'data') {
      dataSize += size;
    }
    offset = start + size + (size % 2);
  }
  if (!rate || !dataSize || dataSize > 3 * rate) throw 'format';
}

async function storedSounds(data?: Preferences): Promise<Preferences | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('focivelo-sounds', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sounds');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('sounds', data ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('sounds');
      const request = data ? store.put(data, preferenceKey) : store.get(preferenceKey);
      transaction.oncomplete = () => resolve(data ?? (request.result as Preferences | undefined));
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function readClip(file: File): Promise<Clip> {
  if (file.size < 44 || file.size > 1024 * 1024) throw new Error('format');
  const bytes = await file.arrayBuffer();
  validateWave(bytes);
  return { bytes, name: file.name, enabled: false };
}

export function useSounds(enabled: boolean, current: AppPort['current']) {
  const [settings, setSettings] = useState(defaults);
  const [available, setAvailable] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const latest = useRef(defaults);
  const active = useRef<(() => void) | null>(null);
  const sample = useRef<CueSample | undefined>(undefined);
  const snapshot = useRef(current);
  const player = useRef<HTMLAudioElement | null>(null);

  async function play(clip: Clip, volume: number) {
    active.current?.();
    const element = player.current ?? new Audio();
    player.current = element;
    const url = URL.createObjectURL(new Blob([clip.bytes], { type: 'audio/wav' }));
    let cancelled = false;
    function release() {
      if (active.current !== stop) return;
      active.current = null;
      element.onended = element.onerror = null;
      element.pause();
      element.removeAttribute('src');
      URL.revokeObjectURL(url);
    }
    function stop() {
      cancelled = true;
      release();
    }
    active.current = stop;
    element.onended = element.onerror = release;
    element.volume = volume / 100;
    element.src = url;
    try {
      await element.play();
    } catch (error) {
      release();
      if (!cancelled) throw error;
    }
  }

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void storedSounds().then(data => {
      if (!live) return;
      latest.current = data ?? defaults;
      setSettings(latest.current);
      setAvailable(true);
    }).catch(() => { if (live) setStorageFailed(true); });
    return () => { live = false; active.current?.(); };
  }, [enabled]);

  function observe() {
    const timed = snapshot.current;
    if (!timed) return;
    const { view, at } = timed;
    const { timer, sessions } = view.data;
    const ended = timer.last_result ? sessions?.at(-1) : undefined;
    const now: CueSample = {
      at: Date.now(), visible: !document.hidden,
      status: timer.status, phase: timer.phase, id: timer.entry?.id, started: timer.entry?.started_utc,
      ended: ended && { id: ended.id, at: ended.ended_utc, uncertain: ended.uncertain },
      elapsed: view.elapsed + (timer.status === 'running' ? Math.max(0, performance.now() - at) : 0),
      planned: view.planned,
    };
    const cue = nextCue(sample.current, now);
    sample.current = now;
    const config = latest.current;
    const clip = cue && config.clips[cue];
    if (available && clip && clip.enabled && !config.muted) void play(clip, config.volume).catch(() => {});
  }
  useEffect(() => {
    snapshot.current = current;
    if (enabled) observe();
  }, [current, enabled, available]);

  useEffect(() => {
    if (!enabled) return;
    // Visibility changes start a new observation baseline.
    const visibility = () => { sample.current = undefined; };
    document.addEventListener('visibilitychange', visibility);
    const interval = !settings.muted && settings.clips.progress?.enabled && current?.view.data.timer.status === 'running'
      ? window.setInterval(observe, 1000) : undefined;
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [enabled, available, settings, current?.view.data.timer.status]);

  async function save(data: Preferences) {
    await storedSounds(data);
    latest.current = data;
    setSettings(data);
    active.current?.();
  }

  return {
    settings, available, storageFailed,
    setMuted(muted: boolean) {
      if (muted) active.current?.();
      return save({ ...latest.current, muted });
    },
    setVolume: (volume: number) => save({ ...latest.current, volume }),
    async setClip(cue: Cue, file: File | null) {
      const clip = file ? await readClip(file).catch(() => { throw 'format'; }) : undefined;
      const clips = { ...latest.current.clips };
      if (clip) clips[cue] = clip;
      else delete clips[cue];
      await save({ ...latest.current, clips });
    },
    async enableClip(cue: Cue, enabled: boolean) {
      const clip = latest.current.clips[cue];
      if (clip) await save({ ...latest.current, clips: { ...latest.current.clips, [cue]: { ...clip, enabled } } });
    },
    async preview(cue: Cue) {
      const { clips, muted, volume } = latest.current;
      const clip = clips[cue];
      if (clip && !muted) await play(clip, volume);
    },
  };
}

export type Sounds = ReturnType<typeof useSounds>;
