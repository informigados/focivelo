#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod autostart;
mod updates;
mod widget;

use focus_core::{Action, Clock, Locale, Snapshot, Status};
use focus_storage::Runtime;
use serde::Serialize;
use std::{
    path::PathBuf,
    sync::{Condvar, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewWindow,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum ProjectLink {
    Informigados,
    AlexBrito,
    Repository,
    Studio,
    Releases,
}

#[tauri::command]
fn open_project_link(window: WebviewWindow, destination: ProjectLink) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    let url = match destination {
        ProjectLink::Informigados => "https://github.com/informigados",
        ProjectLink::AlexBrito => "https://github.com/alexbritodev",
        ProjectLink::Repository => "https://github.com/informigados/focivelo",
        ProjectLink::Studio => "https://informigados.com.br/",
        ProjectLink::Releases => "https://github.com/informigados/focivelo/releases/latest",
    };
    window
        .opener()
        .open_url(url, None::<&str>)
        .map_err(|_| "link")
}

struct Desktop {
    start: Instant,
    runtime: Mutex<Runtime>,
    wake: Condvar,
    updates: updates::UpdateGate,
}

#[derive(Clone, Serialize)]
struct Change {
    revision: u64,
}

impl Desktop {
    fn clock(&self) -> Clock {
        Clock {
            mono: self.start.elapsed().as_millis() as u64,
            utc: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as i64,
        }
    }

    fn tell(&self, app: &AppHandle, runtime: &Runtime, finished: bool) {
        let data = runtime.data();
        let prefs = &data.preferences;
        let snapshot = runtime.snapshot(self.clock());
        let change = Change {
            revision: data.revision,
        };
        let notification = (finished && prefs.notifications).then_some(match prefs.locale {
            Locale::Pt | Locale::PtPt => "Etapa concluída. A próxima etapa está pronta.",
            Locale::En => "Stage complete. The next stage is ready.",
            Locale::Es => "Etapa completada. La siguiente etapa está lista.",
        });
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            update_tray(&handle, snapshot);
            let _ = handle.emit("state-changed", change);
            if let Some(message) = notification {
                let result = handle
                    .notification()
                    .builder()
                    .title("Focivelo")
                    .body(message)
                    .show();
                if result.is_err() {
                    let _ = handle.emit("notification-failed", ());
                }
            }
        });
    }

    fn tick(&self, app: &AppHandle, runtime: &mut Runtime, now: Clock) -> Result<(), &'static str> {
        let revision = runtime.data().revision;
        let finished = runtime.tick(now)?;
        if runtime.data().revision != revision {
            self.tell(app, runtime, finished);
        }
        Ok(())
    }
}

#[tauri::command]
fn get_snapshot(app: AppHandle, state: State<'_, Desktop>) -> Result<Snapshot, &'static str> {
    let mut runtime = state.runtime.lock().map_err(|_| "storage")?;
    let now = state.clock();
    state.tick(&app, &mut runtime, now)?;
    Ok(runtime.snapshot(now))
}

#[tauri::command]
fn dispatch(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, Desktop>,
    action: Action,
    revision: u64,
) -> Result<Snapshot, &'static str> {
    if window.label() != "main"
        && !matches!(
            action,
            Action::Start | Action::Pause | Action::PinWidget { .. }
        )
    {
        return Err("invalid");
    }
    let mut runtime = state.runtime.lock().map_err(|_| "storage")?;
    if !state.updates.allows_changes() {
        return Err("update_busy");
    }
    let now = state.clock();
    state.tick(&app, &mut runtime, now)?;
    let previous = runtime.data().preferences.widget;
    let snapshot = runtime.dispatch(action, revision, now)?;
    widget::sync(&app, previous, snapshot.data.preferences.widget);
    state.tell(&app, &runtime, false);
    state.wake.notify_one();
    Ok(snapshot)
}

#[tauri::command]
fn export_data(window: WebviewWindow, state: State<'_, Desktop>) -> Result<String, &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    state.runtime.lock().map_err(|_| "storage")?.export()
}

#[tauri::command]
async fn restore_backup(
    app: AppHandle,
    window: WebviewWindow,
    input: String,
    revision: u64,
) -> Result<Snapshot, &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Desktop>();
        let mut runtime = state.runtime.lock().map_err(|_| "storage")?;
        if !state.updates.allows_changes() {
            return Err("update_busy");
        }
        let now = state.clock();
        state.tick(&app, &mut runtime, now)?;
        let previous = runtime.data().preferences.widget;
        let snapshot = runtime.restore_backup(&input, revision, now)?;
        widget::sync(&app, previous, snapshot.data.preferences.widget);
        state.tell(&app, &runtime, false);
        state.wake.notify_one();
        Ok(snapshot)
    })
    .await
    .map_err(|_| "storage")?
}

#[tauri::command]
async fn open_widget(app: AppHandle, window: WebviewWindow) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    if let Some(widget) = app.get_webview_window("widget") {
        widget.show().map_err(|_| "window")?;
        return widget.set_focus().map_err(|_| "window");
    }
    let (preferences, locale) = {
        let state = app.state::<Desktop>();
        let runtime = state.runtime.lock().map_err(|_| "storage")?;
        let preferences = &runtime.data().preferences;
        (preferences.widget, preferences.locale)
    };
    widget::open(&app, &window, preferences, locale).map_err(|_| "window")
}

#[tauri::command]
fn close_widget(window: WebviewWindow) -> Result<(), &'static str> {
    if window.label() != "widget" {
        return Err("invalid");
    }
    window.close().map_err(|_| "window")
}

#[tauri::command]
fn enter_fullscreen(window: WebviewWindow) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    window.set_fullscreen(true).map_err(|_| "fullscreen")
}

#[tauri::command]
fn leave_fullscreen(window: WebviewWindow) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    window.set_fullscreen(false).map_err(|_| "fullscreen")
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

struct TrayMenu {
    show: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

fn tray_labels(locale: Locale) -> (&'static str, &'static str, &'static str, &'static str) {
    match locale {
        Locale::Pt => ("Abrir Focivelo", "Pausar", "Continuar", "Sair"),
        Locale::PtPt => ("Abrir Focivelo", "Pausar", "Retomar", "Sair"),
        Locale::En => ("Open Focivelo", "Pause", "Resume", "Quit"),
        Locale::Es => ("Abrir Focivelo", "Pausar", "Reanudar", "Salir"),
    }
}

fn update_tray(app: &AppHandle, snapshot: Snapshot) {
    if let Some(window) = app.get_webview_window("widget") {
        let title = widget::title(snapshot.data.preferences.locale);
        if window.title().is_ok_and(|current| current != title) {
            let _ = window.set_title(title);
        }
    }
    if let Some(tray) = app.tray_by_id("focivelo") {
        if let Some(items) = app.try_state::<TrayMenu>() {
            let (show, pause, resume, quit) = tray_labels(snapshot.data.preferences.locale);
            let status = snapshot.data.timer.status;
            let _ = items.show.set_text(show);
            let _ = items.toggle.set_text(if status == Status::Running {
                pause
            } else {
                resume
            });
            let _ = items.toggle.set_enabled(status != Status::Ready);
            let _ = items.quit.set_text(quit);
        }
        let seconds = snapshot.planned.map_or(snapshot.elapsed / 1000, |p| {
            p.saturating_sub(snapshot.elapsed).div_ceil(1000)
        });
        let _ = tray.set_tooltip(Some(format!(
            "Focivelo · {:02}:{:02}",
            seconds / 60,
            seconds % 60
        )));
    }
}

fn tray_action(app: &AppHandle, id: &str) {
    if id == "show" {
        show_main(app);
        return;
    }
    let state = app.state::<Desktop>();
    let Ok(mut runtime) = state.runtime.lock() else {
        return;
    };
    if !state.updates.allows_changes() {
        return;
    }
    let now = state.clock();
    if state.tick(app, &mut runtime, now).is_err() {
        return;
    }
    let revision = runtime.data().revision;
    let action = match runtime.data().timer.status {
        Status::Running => Some(Action::Pause),
        Status::Paused if id == "toggle" => Some(Action::Start),
        _ => None,
    };
    if let Some(action) = action {
        if runtime.dispatch(action, revision, now).is_err() {
            return;
        }
        state.tell(app, &runtime, false);
        state.wake.notify_one();
    }
    drop(runtime);
    if id == "quit" {
        if let Some(window) = app.get_webview_window("widget") {
            widget::remember_position(&window);
        }
        app.exit(0);
    }
}

fn run_scheduler(app: AppHandle) {
    let state = app.state::<Desktop>();
    let Ok(mut runtime) = state.runtime.lock() else {
        return;
    };
    loop {
        let now = state.clock();
        let successful = state.tick(&app, &mut runtime, now).is_ok();
        let next = if successful {
            runtime.wake_after(now)
        } else {
            Some(2_000)
        };
        if successful && next.is_some() {
            let seconds = runtime.display_seconds(now);
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                if let Some(tray) = handle.tray_by_id("focivelo") {
                    let _ = tray.set_tooltip(Some(format!(
                        "Focivelo · {:02}:{:02}",
                        seconds / 60,
                        seconds % 60
                    )));
                }
            });
        }
        let result = match next {
            Some(ms) => state
                .wake
                .wait_timeout(runtime, Duration::from_millis(ms))
                .map(|(guard, _)| guard),
            None => match state.wake.wait(runtime) {
                Ok(guard) => {
                    runtime = guard;
                    continue;
                }
                Err(_) => return,
            },
        };
        let Ok(guard) = result else {
            return;
        };
        runtime = guard;
    }
}

fn data_path(app: &AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    #[cfg(target_os = "windows")]
    {
        let executable = std::env::current_exe()?;
        if let Some(parent) = executable
            .parent()
            .filter(|p| p.join("portable.flag").is_file())
        {
            return Ok(parent.join("Focivelo-dados"));
        }
    }
    Ok(app.path().app_local_data_dir()?)
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let path = data_path(app.handle())?;
            let runtime = Runtime::open(&path).map_err(|e| std::io::Error::other(e.to_string()))?;
            let state = Desktop {
                start: Instant::now(),
                runtime: Mutex::new(runtime),
                wake: Condvar::new(),
                updates: updates::UpdateGate::default(),
            };
            let snapshot = state
                .runtime
                .lock()
                .expect("initial runtime")
                .snapshot(state.clock());
            app.manage(state);
            if let Some(icon) = app.default_window_icon() {
                let (show, _, resume, quit) = tray_labels(snapshot.data.preferences.locale);
                let items = TrayMenu {
                    show: MenuItem::with_id(app, "show", show, true, None::<&str>)?,
                    toggle: MenuItem::with_id(app, "toggle", resume, false, None::<&str>)?,
                    quit: MenuItem::with_id(app, "quit", quit, true, None::<&str>)?,
                };
                let menu = Menu::with_items(app, &[&items.show, &items.toggle, &items.quit])?;
                app.manage(items);
                let tray = TrayIconBuilder::with_id("focivelo")
                    .icon(icon.clone())
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| tray_action(app, event.id().as_ref()))
                    .on_tray_icon_event(|tray, event| {
                        if matches!(
                            event,
                            TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            }
                        ) {
                            show_main(tray.app_handle());
                        }
                    });
                match tray.build(app) {
                    Ok(_) => update_tray(app.handle(), snapshot),
                    Err(err) => eprintln!("Focivelo tray: {err}"),
                }
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || run_scheduler(handle));
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.app_handle().tray_by_id("focivelo").is_some() {
                    let _ = window.hide();
                } else {
                    tray_action(window.app_handle(), "quit");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            dispatch,
            export_data,
            restore_backup,
            open_widget,
            close_widget,
            enter_fullscreen,
            leave_fullscreen,
            autostart::login_startup,
            updates::check_update,
            updates::install_update,
            open_project_link
        ])
        .run(tauri::generate_context!())
        .expect("Focivelo could not start");
}
