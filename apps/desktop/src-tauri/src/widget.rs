use focus_core::{Locale, WidgetLayout, WidgetPosition, WidgetPreferences, WidgetSize};
use std::{fs, path::PathBuf};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

fn dimensions(prefs: WidgetPreferences) -> (f64, f64) {
    use WidgetLayout::*;
    use WidgetSize::*;
    match (prefs.layout, prefs.size) {
        (Horizontal, Small) => (344.0, 158.0),
        (Horizontal, Standard) => (380.0, 163.0),
        (Horizontal, Large) => (430.0, 172.0),
        (Circular, Small) => (280.0, 306.0),
        (Circular, Standard) => (328.0, 354.0),
        (Circular, Large) => (400.0, 426.0),
        (Bar, Small) => (336.0, 100.0),
        (Bar, Standard) => (380.0, 108.0),
        (Bar, Large) => (456.0, 130.0),
    }
}

pub fn title(locale: Locale) -> &'static str {
    match locale {
        Locale::Pt | Locale::En => "Focivelo · Mini timer",
        Locale::PtPt | Locale::Es => "Focivelo · Minitemporizador",
    }
}

pub fn open(
    app: &AppHandle,
    main: &WebviewWindow,
    prefs: WidgetPreferences,
    locale: Locale,
) -> tauri::Result<()> {
    let (width, height) = dimensions(prefs);
    let mut builder =
        WebviewWindowBuilder::new(app, "widget", WebviewUrl::App("index.html".into()))
            .title(title(locale))
            .inner_size(width, height)
            .min_inner_size(246.0, 84.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(prefs.pinned)
            .visible(false);
    if matches!(
        prefs.position,
        WidgetPosition::Automatic | WidgetPosition::Centered
    ) {
        builder = builder.center();
    }
    let window = builder.build()?;
    if prefs.position == WidgetPosition::Automatic {
        restore_position(&window);
    }
    window.on_window_event({
        let handle = app.clone();
        let widget = window.clone();
        move |event| {
            if matches!(event, WindowEvent::CloseRequested { .. }) {
                remember_position(&widget);
            }
            if matches!(event, WindowEvent::Destroyed) {
                let _ = handle.emit_to("main", "widget-closed", ());
            }
        }
    });
    if !matches!(
        prefs.position,
        WidgetPosition::Automatic | WidgetPosition::Centered
    ) && place(&window, main, prefs, true).is_err()
    {
        let _ = app.emit("widget-settings-failed", ());
    }
    window.show()?;
    window.set_focus()
}

fn position_file(app: &AppHandle) -> Option<PathBuf> {
    Some(crate::data_path(app).ok()?.join("mini-timer-position"))
}

pub fn remember_position(window: &WebviewWindow) {
    if let (Some(path), Ok(position)) =
        (position_file(window.app_handle()), window.outer_position())
    {
        let _ = fs::write(path, format!("{} {}", position.x, position.y));
    }
}

fn restore_position(window: &WebviewWindow) {
    let Some(saved) =
        position_file(window.app_handle()).and_then(|path| fs::read_to_string(path).ok())
    else {
        return;
    };
    let Some((x, y)) = saved
        .split_once(' ')
        .and_then(|(x, y)| Some((x.parse::<i32>().ok()?, y.parse::<i32>().ok()?)))
    else {
        return;
    };
    if let (Ok(Some(monitor)), Ok(size)) = (
        window.monitor_from_point(f64::from(x), f64::from(y)),
        window.outer_size(),
    ) {
        let area = monitor.work_area();
        let _ = window.set_position(PhysicalPosition::new(
            clamp_position(x, area.position.x, area.size.width, size.width),
            clamp_position(y, area.position.y, area.size.height, size.height),
        ));
    }
}

pub fn sync(app: &AppHandle, before: WidgetPreferences, after: WidgetPreferences) {
    if before == after {
        return;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(window) = handle.get_webview_window("widget") else {
            return;
        };
        let resized = before.layout != after.layout || before.size != after.size;
        let geometry = if resized || before.position != after.position {
            place(&window, &window, after, resized)
        } else {
            Ok(())
        };
        let pin = if before.pinned == after.pinned {
            Ok(())
        } else {
            window.set_always_on_top(after.pinned)
        };
        if geometry.is_err() || pin.is_err() {
            let _ = handle.emit("widget-settings-failed", ());
        }
    });
}

fn place(
    window: &WebviewWindow,
    reference: &WebviewWindow,
    prefs: WidgetPreferences,
    resize: bool,
) -> tauri::Result<()> {
    if prefs.position == WidgetPosition::Automatic {
        if resize {
            let (width, height) = dimensions(prefs);
            window.set_size(tauri::LogicalSize::new(width, height))?;
        }
        return Ok(());
    }

    let Some(monitor) = reference.current_monitor()?.or(window.primary_monitor()?) else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let margin = (12.0 * scale).round() as u32;
    if resize {
        let (width, height) = dimensions(prefs);
        let outer = window.outer_size()?;
        let inner = window.inner_size()?;
        let available = |work: u32, outer: u32, inner: u32| {
            work.saturating_sub(margin * 2)
                .saturating_sub(outer.saturating_sub(inner))
                .max(1)
        };
        window.set_size(PhysicalSize::new(
            ((width * scale).round() as u32).min(available(
                area.size.width,
                outer.width,
                inner.width,
            )),
            ((height * scale).round() as u32).min(available(
                area.size.height,
                outer.height,
                inner.height,
            )),
        ))?;
    }
    let size = window.outer_size()?;
    if prefs.position == WidgetPosition::Centered {
        return window.set_position(PhysicalPosition::new(
            area.position
                .x
                .saturating_add((area.size.width.saturating_sub(size.width) / 2) as i32),
            area.position
                .y
                .saturating_add((area.size.height.saturating_sub(size.height) / 2) as i32),
        ));
    }
    let right = matches!(
        prefs.position,
        WidgetPosition::TopRight | WidgetPosition::BottomRight
    );
    let bottom = matches!(
        prefs.position,
        WidgetPosition::BottomLeft | WidgetPosition::BottomRight
    );
    window.set_position(PhysicalPosition::new(
        anchor(area.position.x, area.size.width, size.width, margin, right),
        anchor(
            area.position.y,
            area.size.height,
            size.height,
            margin,
            bottom,
        ),
    ))
}

fn anchor(start: i32, extent: u32, window: u32, margin: u32, far: bool) -> i32 {
    let room = extent.saturating_sub(window);
    let inset = margin.min(room);
    let offset = if far { room - inset } else { inset };
    (i64::from(start) + i64::from(offset)).clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

fn clamp_position(requested: i32, start: i32, extent: u32, window: u32) -> i32 {
    requested.clamp(start, anchor(start, extent, window, 0, true))
}

#[cfg(test)]
mod tests {
    use super::{anchor, clamp_position};

    #[test]
    fn positions_use_the_available_rect_even_with_negative_monitors_or_oversized_windows() {
        assert_eq!(anchor(-1920, 1920, 400, 12, false), -1908);
        assert_eq!(anchor(-1920, 1920, 400, 12, true), -412);
        assert_eq!(anchor(240, 200, 500, 12, true), 240);
        assert_eq!(anchor(0, 405, 400, 12, false), 5);
        assert_eq!(clamp_position(-30, -1920, 1920, 400), -400);
        assert_eq!(clamp_position(-600, -1920, 1920, 400), -600);
        assert_eq!(clamp_position(100, 0, 300, 450), 0);
    }
}
