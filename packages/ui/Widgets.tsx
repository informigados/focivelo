import type { MouseEvent } from 'react';
import { AppWindow, Circle, Minus, PanelTop } from 'lucide-react';
import type { Dispatch, WidgetLayout, WidgetPosition, WidgetPreferences, WidgetSize, WidgetSurface } from '../contracts';
import type { Strings } from '../i18n';

const positions: WidgetPosition[] = ['automatic', 'centered', 'top_left', 'top_right', 'bottom_left', 'bottom_right'];

export function WidgetSettings({ preferences, t, send, open }: {
  preferences: WidgetPreferences; t: Strings; send: Dispatch; open: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const layouts = [
    { value: 'horizontal', label: t.widgetHorizontal, Icon: AppWindow },
    { value: 'circular', label: t.widgetCircular, Icon: Circle },
    { value: 'bar', label: t.widgetBar, Icon: Minus },
  ] as const;
  const labels = {
    automatic: t.widgetAuto, centered: t.widgetCentered, top_left: t.widgetTopLeft, top_right: t.widgetTopRight,
    bottom_left: t.widgetBottomLeft, bottom_right: t.widgetBottomRight,
  };
  return <section className="panel wide-panel widget-settings">
    <div className="panel-head"><h2>{t.widgetTitle}</h2>
      <button className="primary" onClick={open}><PanelTop size={17} aria-hidden="true" />{t.openWidget}</button>
    </div>
    <p className="muted">{t.widgetNote}</p>
    <p className="muted">{t.widgetDrag}</p>
    <fieldset className="widget-formats">
      <legend>{t.widgetLayout}</legend>
      <div>
        {layouts.map(({ value, label, Icon }) => <label key={value}>
          <input type="radio" name="widget-layout" value={value} checked={value === preferences.layout}
            onChange={event => void send({ type: 'set_widget_layout', layout: event.currentTarget.value as WidgetLayout })} />
          <Icon size={18} aria-hidden="true" />{label}
        </label>)}
      </div>
    </fieldset>
    <div className="fields display-options">
      <label>{t.widgetSize}<select value={preferences.size} onChange={event => void send({ type: 'set_widget_size', size: event.currentTarget.value as WidgetSize })}>
        <option value="small">{t.widgetSmall}</option><option value="standard">{t.contrastStandard}</option><option value="large">{t.widgetLarge}</option>
      </select></label>
      <label>{t.widgetPosition}<select value={preferences.position} onChange={event => void send({ type: 'set_widget_position', position: event.currentTarget.value as WidgetPosition })}>
        {positions.map(position => <option key={position} value={position}>{labels[position]}</option>)}
      </select></label>
      <label>{t.widgetSurface}<select value={preferences.surface}
        onChange={event => void send({ type: 'set_widget_surface', surface: event.currentTarget.value as WidgetSurface })}>
        <option value="solid">{t.widgetSolid}</option><option value="translucent">{t.widgetTranslucent}</option>
        <option value="floating">{t.widgetFloating}</option>
      </select></label>
    </div>
    <label className="check-line"><input type="checkbox" checked={preferences.pinned}
      onChange={event => void send({ type: 'pin_widget', pinned: event.currentTarget.checked })} />{t.pin}</label>
  </section>;
}
