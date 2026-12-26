use focus_core::{Action, Clock, Context, Status, TaskDetails, WeeklyGoals};
use focus_core::{Appearance, Contrast, Locale, Theme, WidgetLayout, WidgetPreferences};
use focus_storage::Runtime;
use tempfile::tempdir;

fn clock(ms: u64) -> Clock {
    Clock {
        mono: ms,
        utc: 1_780_000_000_000 + ms as i64,
    }
}

fn send(app: &mut Runtime, action: Action, ms: u64) {
    let now = clock(ms);
    app.tick(now).unwrap();
    app.dispatch(action, app.data().revision, now).unwrap();
}

#[test]
fn restore_replaces_rows_and_keeps_local_opt_ins_and_revision() {
    let source_dir = tempdir().unwrap();
    let dest_dir = tempdir().unwrap();
    let mut source = Runtime::open(source_dir.path()).unwrap();
    send(
        &mut source,
        Action::SaveTask {
            id: None,
            title: "Backup".into(),
            details: TaskDetails {
                planned_for: Some("2026-12-25".into()),
                project: Some("Estudo".into()),
                tags: vec!["Revisão".into()],
                estimate_minutes: Some(30),
                ..TaskDetails::default()
            },
        },
        0,
    );
    send(&mut source, Action::SelectTask { id: Some(1) }, 0);
    send(&mut source, Action::SetNotifications { enabled: true }, 0);
    send(&mut source, Action::SetMinimize { enabled: true }, 0);
    send(&mut source, Action::SetAdaptation { enabled: true }, 0);
    send(
        &mut source,
        Action::SetWeeklyGoals {
            context: Context::Study,
            goals: WeeklyGoals {
                focus_days: Some(3),
                breaks: Some(5),
            },
        },
        0,
    );
    send(&mut source, Action::Start, 0);
    send(&mut source, Action::Finish, 1800);
    send(
        &mut source,
        Action::Rate {
            id: 2,
            focus: 4,
            fatigue: 2,
        },
        1800,
    );
    send(&mut source, Action::Start, 1900);
    send(&mut source, Action::Pause, 3400);
    let backup = source.export().unwrap();

    let mut dest = Runtime::open(dest_dir.path()).unwrap();
    send(&mut dest, Action::Start, 0);
    send(&mut dest, Action::Finish, 500);
    let revision = dest.data().revision;
    assert_eq!(
        dest.restore_backup(&backup, revision - 1, clock(4000))
            .err(),
        Some("stale")
    );
    let view = dest.restore_backup(&backup, revision, clock(4000)).unwrap();
    assert_eq!(view.data.revision, revision + 1);
    assert_eq!(view.data.timer.status, Status::Paused);
    assert_eq!(view.elapsed, 1500);
    assert!(!view.data.preferences.notifications);
    assert!(!view.data.preferences.minimize);
    assert!(!view.data.preferences.adaptation);
    assert_eq!(
        dest.restore_backup(&backup, revision + 1, clock(4000))
            .err(),
        Some("busy")
    );

    drop(dest);
    let mut dest = Runtime::open(dest_dir.path()).unwrap();
    assert_eq!(dest.data().tasks[0].title, "Backup");
    assert_eq!(dest.data().tasks[0].details, source.data().tasks[0].details);
    assert_eq!(dest.data().rhythms[0].context, Context::Study);
    assert_eq!(dest.data().rhythms[0].goals, source.data().rhythms[0].goals);
    assert_eq!(dest.data().sessions.len(), 1);
    assert_eq!(dest.data().sessions[0].feedback.unwrap().focus, 4);
    assert_eq!(dest.data().sessions[0].task_id, Some(1));
    send(&mut dest, Action::Start, 5000);
    send(&mut dest, Action::Finish, 5500);
    assert_eq!(dest.data().sessions[1].active, 2000);
}

#[test]
fn restores_legacy_and_rejects_invalid_backups_without_changing_data() {
    let dir = tempdir().unwrap();
    let mut app = Runtime::open(dir.path()).unwrap();
    send(
        &mut app,
        Action::AddTask {
            title: "Original".into(),
        },
        0,
    );
    let mut old_data = serde_json::to_value(app.data()).unwrap();
    old_data["tasks"][0]
        .as_object_mut()
        .unwrap()
        .remove("details");
    old_data["rhythms"] = serde_json::json!([
        {"context": "reading", "plan": {"focus": 25, "short": 5, "long": 15, "cycles": 4}, "reset_at": 0, "log": []}
    ]);
    let legacy = old_data.to_string();
    let revision = app.data().revision;
    assert_eq!(
        app.restore_backup("{}", revision, clock(0)).err(),
        Some("backup_invalid")
    );
    assert_eq!(
        app.restore_backup(r#"{"schema_version":42,"data":{}}"#, revision, clock(0))
            .err(),
        Some("backup_version")
    );
    let mut corrupt: serde_json::Value = serde_json::from_str(&legacy).unwrap();
    corrupt["selected"] = 999.into();
    assert_eq!(
        app.restore_backup(&corrupt.to_string(), revision, clock(0))
            .err(),
        Some("backup_invalid")
    );
    corrupt["selected"] = serde_json::Value::Null;
    let duplicate = corrupt["tasks"][0].clone();
    corrupt["tasks"].as_array_mut().unwrap().push(duplicate);
    assert_eq!(
        app.restore_backup(&corrupt.to_string(), revision, clock(0))
            .err(),
        Some("backup_invalid")
    );
    assert_eq!(app.data().revision, revision);
    app.restore_backup(&legacy, revision, clock(0)).unwrap();
    assert_eq!(app.data().tasks[0].title, "Original");
    let old_version = serde_json::json!({"schema_version": 1, "data": old_data});
    app.restore_backup(&old_version.to_string(), revision + 1, clock(0))
        .unwrap();
    assert_eq!(app.data().tasks[0].details, TaskDetails::default());
    assert_eq!(app.data().rhythms[0].goals, WeeklyGoals::default());
}

#[test]
fn restores_v2_backups_and_round_trips_v3_presentation_preferences() {
    let dir = tempdir().unwrap();
    let mut app = Runtime::open(dir.path()).unwrap();
    let mut data = serde_json::to_value(app.data()).unwrap();
    let preferences = data["preferences"].as_object_mut().unwrap();
    preferences.remove("appearance");
    preferences.remove("widget");
    let backup = serde_json::json!({"schema_version": 2, "data": data});
    let revision = app.data().revision;
    app.restore_backup(&backup.to_string(), revision, clock(0))
        .unwrap();
    assert_eq!(app.data().preferences.appearance, Appearance::default());
    assert_eq!(app.data().preferences.widget, WidgetPreferences::default());

    send(
        &mut app,
        Action::SetWidgetLayout {
            layout: WidgetLayout::Circular,
        },
        0,
    );
    send(
        &mut app,
        Action::SetContrast {
            contrast: Contrast::High,
        },
        0,
    );
    send(&mut app, Action::PinWidget { pinned: false }, 0);
    let json = focus_core::encode_backup(app.data()).unwrap();
    let revision = app.data().revision;
    app.restore_backup(&json, revision, clock(0)).unwrap();
    drop(app);

    let app = Runtime::open(dir.path()).unwrap();
    assert_eq!(app.data().preferences.widget.layout, WidgetLayout::Circular);
    assert!(!app.data().preferences.widget.pinned);
    assert_eq!(app.data().preferences.appearance.contrast, Contrast::High);
    assert!(app.data().preferences.appearance.timer_shortcut);
}

#[test]
fn resetting_presentation_preserves_the_running_session_and_other_settings() {
    let dir = tempdir().unwrap();
    let mut app = Runtime::open(dir.path()).unwrap();
    send(&mut app, Action::SetTheme { theme: Theme::Dark }, 0);
    send(
        &mut app,
        Action::SetContrast {
            contrast: Contrast::High,
        },
        0,
    );
    send(&mut app, Action::SetMotion { reduced: true }, 0);
    send(&mut app, Action::SetLocale { locale: Locale::En }, 0);
    send(
        &mut app,
        Action::SetWidgetLayout {
            layout: WidgetLayout::Bar,
        },
        0,
    );
    send(&mut app, Action::SetNotifications { enabled: true }, 0);
    send(&mut app, Action::Start, 0);
    send(&mut app, Action::ResetAppearance, 1000);
    let data = app.data();
    assert_eq!(data.timer.status, Status::Running);
    assert_eq!(data.preferences.appearance, Appearance::default());
    assert_eq!(data.preferences.theme, Theme::System);
    assert!(!data.preferences.reduce_motion);
    assert_eq!(data.preferences.locale, Locale::En);
    assert_eq!(data.preferences.widget.layout, WidgetLayout::Bar);
    assert!(data.preferences.notifications);
}

#[test]
fn failed_restore_rolls_back_history_and_preferences() {
    let dir = tempdir().unwrap();
    let mut app = Runtime::open(dir.path()).unwrap();
    send(&mut app, Action::Start, 0);
    send(&mut app, Action::Finish, 800);
    let revision = app.data().revision;
    let empty = focus_core::encode_backup(&Default::default()).unwrap();
    let db = rusqlite::Connection::open(dir.path().join("focivelo.sqlite3")).unwrap();
    db.execute_batch("CREATE TRIGGER deny_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'test'); END;").unwrap();
    assert_eq!(
        app.restore_backup(&empty, revision, clock(1000)).err(),
        Some("storage")
    );
    assert_eq!(app.data().revision, revision);
    drop(app);
    let app = Runtime::open(dir.path()).unwrap();
    assert_eq!(app.data().revision, revision);
    assert_eq!(app.data().sessions.len(), 1);
}
