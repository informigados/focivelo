import { useEffect, useRef, useState } from 'react';
import { FileUp, Play, Trash2 } from 'lucide-react';
import type { Strings } from '../i18n';
import type { Cue } from './soundCues';
import type { Sounds } from './sounds';

const cues: Cue[] = ['focusStart', 'restStart', 'progress', 'focusEnd', 'restEnd'];
const levels = [20, 40, 60, 80, 100];

export function SoundSettings({ sounds, t }: { sounds: Sounds; t: Strings }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const focusCue = useRef<Cue | null>(null);
  const importButtons = useRef<Partial<Record<Cue, HTMLButtonElement>>>({});
  const { settings, available, storageFailed } = sounds;
  const labels: Record<Cue, string> = {
    focusStart: t.soundFocusStart, restStart: t.soundRestStart, progress: t.soundProgress,
    focusEnd: t.soundFocusEnd, restEnd: t.soundRestEnd,
  };

  useEffect(() => {
    if (busy || focusCue.current === null) return;
    importButtons.current[focusCue.current]?.focus();
    focusCue.current = null;
  }, [busy]);

  async function change(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setError('');
    setBusy(true);
    try { await action(); }
    catch (failure) { setError(failure === 'format' ? t.soundInvalid : t.soundStorageError); }
    finally { pending.current = false; setBusy(false); }
  }

  return <section className="panel wide-panel sound-panel">
    <h2 id="settings-sounds" tabIndex={-1}>{t.sounds}</h2>
    <p className="muted">{t.soundsHelp}</p>
    {storageFailed && <p role="alert" className="notice error">{t.soundStorageError}</p>}
    {error && <p role="alert" className="notice error">{error}</p>}
    <fieldset className="sound-fields" disabled={!available} aria-busy={busy || undefined} aria-label={t.sounds}>
      <div className="fields">
        <label>{t.soundVolume}<select value={settings.volume}
          onChange={event => void change(() => sounds.setVolume(Number(event.currentTarget.value)))}>
          {levels.map(level => <option key={level} value={level}>{level}%</option>)}
        </select></label>
        <label className="check-line"><input type="checkbox" checked={settings.muted}
          onChange={event => void change(() => sounds.setMuted(event.currentTarget.checked))} />{t.soundMute}</label>
      </div>
      {cues.map(cue => {
        const clip = settings.clips[cue];
        const label = labels[cue];
        return <fieldset key={cue} className="sound-row">
          <legend>{label}</legend>
          {clip && <p id={`sound-name-${cue}`} className="muted sound-filename">{clip.name}</p>}
          <input id={`sound-file-${cue}`} type="file" accept=".wav,audio/wav,audio/x-wav" hidden
            aria-label={`${t.soundChoose} · ${label}`} onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file && !pending.current) {
                focusCue.current = cue;
                void change(() => sounds.setClip(cue, file));
              }
            }} />
          <div className="actions">
            <button type="button" ref={node => {
              if (node) importButtons.current[cue] = node;
              else delete importButtons.current[cue];
            }} aria-describedby={clip ? `sound-name-${cue}` : undefined}
              onClick={() => { if (!pending.current) document.getElementById(`sound-file-${cue}`)?.click(); }}>
              <FileUp size={17} aria-hidden="true" />{t.soundChoose}
            </button>
            {clip && <>
              <button type="button" disabled={settings.muted} onClick={() => {
                if (pending.current) return;
                setError('');
                void sounds.preview(cue).catch(() => setError(t.soundPlaybackError));
              }}><Play size={17} aria-hidden="true" />{t.soundPreview}</button>
              <button type="button" onClick={() => {
                if (pending.current) return;
                focusCue.current = cue;
                void change(() => sounds.setClip(cue, null));
              }}><Trash2 size={17} aria-hidden="true" />{t.soundRemove}</button>
            </>}
          </div>
          {clip && <label className="check-line"><input type="checkbox" checked={clip.enabled}
            onChange={event => void change(() => sounds.enableClip(cue, event.currentTarget.checked))} />{t.soundEnable}</label>}
        </fieldset>;
      })}
    </fieldset>
  </section>;
}
