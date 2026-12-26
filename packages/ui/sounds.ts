import { useEffect, useRef, useState } from 'react';
import type { AppPort } from '../contracts';
import { nextCue, type Cue, type CueSample } from './soundCues';

export const soundPresets = ['wood', 'glass', 'chime', 'ceramic', 'frost', 'felt'] as const;
export type SoundPreset = typeof soundPresets[number];
type CustomClip = { bytes: ArrayBuffer; name: string; enabled: boolean; preset?: never };
type Clip = CustomClip | { preset: SoundPreset; enabled: boolean };
type Preferences = { muted: boolean; volume: number; clips: Partial<Record<Cue, Clip>>; customClips?: Partial<Record<Cue, CustomClip>>;
  progressSteps?: 2 | 4; progressFocusOnly?: boolean };
const defaults: Preferences = { muted: true, volume: 40, clips: {
  focusStart: { preset: 'wood', enabled: false }, restStart: { preset: 'wood', enabled: false },
  progress: { preset: 'glass', enabled: false }, focusEnd: { preset: 'chime', enabled: false },
  restEnd: { preset: 'glass', enabled: false },
} };
const preferenceKey = 'preferences';
const maxSeconds = 3;
const maxBytes = 1024 * 1024;
export const soundExtensions = ['mp3', 'wav', 'm4a', 'ogg'] as const;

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
  if (!rate || !dataSize || dataSize > maxSeconds * rate) throw 'format';
}

async function decodeToWave(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const sampleRate = 24_000;
  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  const samples = await decoder.decodeAudioData(bytes);
  if (!samples.length || samples.duration > maxSeconds || samples.numberOfChannels > 2) throw 'format';
  const wave = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(wave);
  new Uint8Array(wave).set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, wave.byteLength - 8, true);
  new Uint8Array(wave).set(new TextEncoder().encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  new Uint8Array(wave).set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, samples.length * 2, true);
  const left = samples.getChannelData(0);
  const right = samples.getChannelData(samples.numberOfChannels - 1);
  for (let frame = 0; frame < samples.length; frame++) {
    const sample = Math.max(-1, Math.min(1, (left[frame]! + right[frame]!) / 2));
    view.setInt16(44 + frame * 2, Math.round(sample * 32767), true);
  }
  return wave;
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

async function readClip(file: File): Promise<CustomClip> {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  if (file.size < 44 || file.size > maxBytes || !soundExtensions.some(format => format === extension)) throw 'format';
  const bytes = await file.arrayBuffer();
  if (extension === 'wav') {
    validateWave(bytes);
    return { bytes, name: file.name, enabled: false };
  }
  return { bytes: await decodeToWave(bytes), name: file.name, enabled: false };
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

  function customClip(config: Preferences, cue: Cue) {
    const selected = config.clips[cue];
    return selected?.preset === undefined && selected ? selected : config.customClips?.[cue];
  }

  async function play(clip: Clip, volume: number) {
    active.current?.();
    const element = player.current ?? new Audio();
    player.current = element;
    const custom = clip.preset === undefined;
    const url = custom ? URL.createObjectURL(new Blob([clip.bytes], { type: 'audio/wav' })) : `/sounds/${clip.preset}.wav`;
    let cancelled = false;
    function release() {
      if (active.current !== stop) return;
      active.current = null;
      element.onended = element.onerror = null;
      element.pause();
      element.removeAttribute('src');
      if (custom) URL.revokeObjectURL(url);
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
    let ended;
    if (timer.last_result && sessions) {
      for (let index = sessions.length - 1; index >= 0; index--) {
        const entry = sessions[index];
        if (entry && !entry.manual) { ended = entry; break; }
      }
    }
    const now: CueSample = {
      at: Date.now(), visible: !document.hidden,
      status: timer.status, phase: timer.phase, id: timer.entry?.id, started: timer.entry?.started_utc,
      ended: ended && { id: ended.id, at: ended.ended_utc, uncertain: ended.uncertain },
      elapsed: view.elapsed + (timer.status === 'running' ? Math.max(0, performance.now() - at) : 0),
      planned: view.planned,
    };
    const config = latest.current;
    const cue = nextCue(sample.current, now, config.progressSteps === 2 ? 2 : 4);
    sample.current = now;
    if (cue === 'progress' && config.progressFocusOnly && now.phase !== 'focus') return;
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

  function saveClip(cue: Cue, clip: Clip | undefined, custom: CustomClip | undefined) {
    const config = latest.current;
    const clips = { ...config.clips };
    const customClips = { ...config.customClips };
    if (clip) clips[cue] = clip;
    else delete clips[cue];
    if (custom && (!clip || clip.preset !== undefined)) customClips[cue] = custom;
    else delete customClips[cue];
    return save({ ...config, clips, customClips });
  }

  return {
    settings, available, storageFailed, customClip: (cue: Cue) => customClip(settings, cue),
    setMuted(muted: boolean) {
      if (muted) active.current?.();
      return save({ ...latest.current, muted });
    },
    setVolume: (volume: number) => save({ ...latest.current, volume }),
    setProgressSteps: (progressSteps: 2 | 4) => save({ ...latest.current, progressSteps }),
    setProgressFocusOnly: (progressFocusOnly: boolean) => save({ ...latest.current, progressFocusOnly }),
    async setClip(cue: Cue, file: File | null) {
      const clip = file ? await readClip(file).catch(() => { throw 'format'; }) : undefined;
      await saveClip(cue, clip, undefined);
    },
    selectSource(cue: Cue, source: SoundPreset | 'custom' | '') {
      const config = latest.current;
      const custom = customClip(config, cue);
      const enabled = config.clips[cue]?.enabled ?? false;
      const clip = source === 'custom' ? custom && { ...custom, enabled } : source ? { preset: source, enabled } : undefined;
      return saveClip(cue, clip, custom);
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
