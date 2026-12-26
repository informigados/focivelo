use focus_core::{Locale, WidgetLayout, WidgetPosition, WidgetPreferences, WidgetSize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

fn dimensions(prefs: WidgetPreferences) -> (f64, f64) {
    use WidgetLayout::*;
    use WidgetSize::*;
    match (prefs.layout, prefs.size) {
        (Horizontal, Small) => (344.0, 184.0),
        (Horizontal, Standard) => (396.0, 192.0),
        (Horizontal, Large) => (480.0, 210.0),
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
            .always_on_top(prefs.pinned)
            .visible(false);
    if prefs.position == WidgetPosition::Automatic {
        builder = builder.center();
    }
    let window = builder.build()?;
    window.on_window_event({
        let handle = app.clone();
        move |event| {
            if matches!(event, WindowEvent::Destroyed) {
                let _ = handle.emit_to("main", "widget-closed", ());
            }
        }
    });
    if prefs.position != WidgetPosition::Automatic && place(&window, main, prefs, true).is_err() {
        let _ = app.emit("widget-settings-failed", ());
    }
    window.show()?;
    window.set_focus()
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

#[cfg(test)]
mod tests {
    use super::anchor;

    #[test]
    fn positions_use_the_available_rect_even_with_negative_monitors_or_oversized_windows() {
        assert_eq!(anchor(-1920, 1920, 400, 12, false), -1908);
        assert_eq!(anchor(-1920, 1920, 400, 12, true), -412);
        assert_eq!(anchor(240, 200, 500, 12, true), 240);
        assert_eq!(anchor(0, 405, 400, 12, false), 5);
    }
}
