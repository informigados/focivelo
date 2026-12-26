import { useEffect, useState, type FormEvent } from 'react';
import { Accessibility, Bell, Check, Clock3, Palette, Settings2, ShieldCheck, Volume2 } from 'lucide-react';
import type { AppPort, Dispatch, Locale, Plan, Snapshot } from '../contracts';
import { languages, type Strings } from '../i18n';
import { AppearanceSettings } from './Appearance';
import { SectionLinks, type SectionLink } from './SectionLinks';
import type { Background } from './background';
import { SoundSettings } from './SoundSettings';
import type { Sounds } from './sounds';

export function Settings({ view, t, send, web, background, loginStartup, sounds }: {
  view: Snapshot; t: Strings; send: Dispatch; web: boolean; background: Background; loginStartup: AppPort['loginStartup']; sounds: Sounds;
}) {
  const prefs = view.data.preferences;
  const sections: SectionLink[] = [
    ['settings-general', t.general, Settings2], ['settings-appearance', t.theme, Palette], ['settings-accessibility', t.accessibility, Accessibility],
    ['settings-timer', t.timer, Clock3], ...(!web ? [['settings-alerts', t.alerts, Bell] as SectionLink] : []),
    ['settings-sounds', t.sounds, Volume2], ['settings-data', t.dataPrivacy, ShieldCheck],
  ];
  const fields: [keyof Plan, string, number, number][] = [
    ['focus', t.focus, 5, 90], ['short', t.short, 1, 30], ['long', t.long, 1, 30], ['cycles', t.longEvery, 1, 8],
  ];
  function saveCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void send({
      type: 'set_custom',
      plan: { focus: Number(values.get('focus')), short: Number(values.get('short')), long: Number(values.get('long')), cycles: Number(values.get('cycles')) },
    });
  }
  return <>
    <SectionLinks label={t.settingsSections} sections={sections} />
    <section className="panel wide-panel">
      <h2 id="settings-general" tabIndex={-1}>{t.general}</h2>
      <div className="fields">
        <label>{t.language}<select value={prefs.locale} onChange={event => void send({ type: 'set_locale', locale: event.currentTarget.value as Locale })}>
          {Object.entries(languages).map(([language, name]) => <option key={language} value={language} lang={language}>{name}</option>)}
        </select></label>
      </div>
      {loginStartup && <LoginStartup setting={loginStartup} t={t} />}
    </section>
    <AppearanceSettings prefs={prefs} t={t} send={send} background={background} />
    <section className="panel wide-panel"><h2 id="settings-timer" tabIndex={-1}>{t.durations}</h2>
      <form key={JSON.stringify(prefs.custom)} onSubmit={saveCustom}><fieldset disabled={view.data.timer.status !== 'ready'} className="fields">
        {fields.map(([key, label, min, max]) => <label key={key}>{label}
          <input type="number" name={key} min={min} max={max} required defaultValue={prefs.custom[key]} />
        </label>)}
        <button className="primary"><Check size={17} aria-hidden="true" />{t.applyCustom}</button>
      </fieldset></form>
      {view.data.timer.status !== 'ready' && <p className="muted">{t.finishFirst}</p>}
    </section>
    {!web && <section className="panel wide-panel wide-span"><h2 id="settings-alerts" tabIndex={-1}>{t.alerts}</h2>
      <label className="check-line"><input type="checkbox" checked={prefs.notifications}
        onChange={event => void send({ type: 'set_notifications', enabled: event.currentTarget.checked })} />{t.notifications}</label>
      <p className="muted tray-help">{t.closeToTray}</p>
    </section>}
    <SoundSettings sounds={sounds} t={t} />
  </>;
}

function LoginStartup({ setting, t }: { setting: NonNullable<AppPort['loginStartup']>; t: Strings }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void setting().then(value => { if (active) setEnabled(value); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [setting]);

  async function change(value: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      setEnabled(await setting(value));
    } catch {
      setFailed(true);
      try { setEnabled(await setting()); } catch { /* Keep the last confirmed setting. */ }
    } finally {
      setBusy(false);
    }
  }

  return <>
    {enabled !== null && <label className="check-line"><input type="checkbox" checked={enabled} disabled={busy}
      onChange={event => void change(event.currentTarget.checked)} />{t.startWithWindows}</label>}
    {failed && <p role="alert" className="notice error">{t.startWithWindowsError}</p>}
  </>;
}
