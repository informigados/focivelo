import { useEffect, useRef, useState } from 'react';
import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import type { Backdrop, Contrast, CounterEffect, Dispatch, Snapshot, TextScale, Theme } from '../contracts';
import type { Strings } from '../i18n';
import { Confirm, CounterPreview } from './Timer';
import type { Background } from './background';

export function AppearanceSettings({ prefs, t, send, background }: {
  prefs: Snapshot['data']['preferences']; t: Strings; send: Dispatch; background: Background;
}) {
  const { appearance } = prefs;
  const [reset, setReset] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const restoreImportFocus = useRef(false);

  useEffect(() => {
    if (saving || !restoreImportFocus.current) return;
    restoreImportFocus.current = false;
    importButton.current?.focus();
  }, [saving]);

  async function saveBackground(file: File | null) {
    restoreImportFocus.current = !file;
    setSaving(true);
    setFailed(false);
    setSaved(false);
    try {
      await background.save(file);
      if (file || appearance.backdrop === 'custom') await send({ type: 'set_backdrop', backdrop: file ? 'custom' : 'plain' });
      setSaved(Boolean(file));
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  const percent = new Intl.NumberFormat(prefs.locale, { style: 'percent', maximumFractionDigits: 1 });
  return <>
    <section className="panel wide-panel">
      <h2 id="settings-appearance" tabIndex={-1}>{t.theme}</h2>
      <div className="fields display-options">
        <label>{t.theme}<select value={prefs.theme} onChange={event => void send({ type: 'set_theme', theme: event.currentTarget.value as Theme })}>
          <option value="system">{t.system}</option><option value="light">{t.appearanceLight}</option><option value="dark">{t.dark}</option>
        </select></label>
        <label>{t.backdrop}<select value={appearance.backdrop} onChange={event => void send({ type: 'set_backdrop', backdrop: event.currentTarget.value as Backdrop })}>
          <option value="plain">{t.backdropPlain}</option><option value="soft">{t.backdropSoft}</option>
          <option value="custom" disabled={!background.url}>{t.backdropCustom}</option>
        </select></label>
        <label>{t.counterEffect}<select value={appearance.counter_effect}
          onChange={event => void send({ type: 'set_counter_effect', effect: event.currentTarget.value as CounterEffect })}>
          <option value="sweep">{t.counterSweep}</option><option value="steps">{t.counterSteps}</option>
          <option value="fade">{t.counterFade}</option><option value="still">{t.counterStill}</option>
        </select></label>
      </div>
      <CounterPreview key={appearance.counter_effect} effect={appearance.counter_effect} t={t} />
      {appearance.backdrop !== 'plain' && appearance.contrast === 'high' && <p className="muted">{t.highContrastBackground}</p>}
      {appearance.backdrop === 'custom' && !background.url && <p className="muted">{t.backdropMissing}</p>}
      <input ref={chooser} type="file" hidden aria-label={t.importBackdrop} accept="image/jpeg,image/png,image/webp" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void saveBackground(file);
      }} />
      <div className="actions settings-actions">
        <button ref={importButton} type="button" disabled={saving} onClick={() => chooser.current?.click()}><ImagePlus size={17} aria-hidden="true" />{t.importBackdrop}</button>
        {background.url && <button type="button" disabled={saving} onClick={() => void saveBackground(null)}><Trash2 size={17} aria-hidden="true" />{t.removeBackdrop}</button>}
      </div>
      {failed && <p role="alert" className="notice error">{t.backdropError}</p>}
      <p role="status" className="sr-only">{saved ? t.backdropSaved : ''}</p>
    </section>
    <section className="panel wide-panel">
      <h2 id="settings-accessibility" tabIndex={-1}>{t.accessibility}</h2>
      <div className="fields display-options">
        <label>{t.contrast}<select value={appearance.contrast} onChange={event => void send({ type: 'set_contrast', contrast: event.currentTarget.value as Contrast })}>
          <option value="system">{t.system}</option><option value="standard">{t.contrastStandard}</option><option value="high">{t.contrastHigh}</option>
        </select></label>
        <label>{t.textScale}<select value={appearance.text_scale} onChange={event => void send({ type: 'set_text_scale', scale: event.currentTarget.value as TextScale })}>
          <option value="normal">{percent.format(1)}</option><option value="large">{percent.format(1.125)}</option><option value="extra_large">{percent.format(1.25)}</option>
        </select></label>
      </div>
      <label className="check-line"><input type="checkbox" checked={prefs.reduce_motion}
        onChange={event => void send({ type: 'set_motion', reduced: event.currentTarget.checked })} />{t.reduceMotion}</label>
      <label className="check-line"><input type="checkbox" checked={appearance.timer_shortcut}
        onChange={event => void send({ type: 'set_timer_shortcut', enabled: event.currentTarget.checked })} />{t.timerShortcut}</label>
      <div className="actions settings-actions">
        <button type="button" onClick={() => setReset(true)}><RotateCcw size={17} aria-hidden="true" />{t.resetAppearance}</button>
      </div>
      {reset && <Confirm title={t.resetAppearance} text={t.resetAppearancePrompt} t={t}
        onClose={() => setReset(false)} onAccept={() => void send({ type: 'reset_appearance' })} />}
    </section>
  </>;
}
