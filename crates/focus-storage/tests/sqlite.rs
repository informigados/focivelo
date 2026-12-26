use focus_core::{Action, Clock, Method, Phase, Status};
use focus_storage::Runtime;
use tempfile::tempdir;

#[test]
fn migrates_version_one_database_without_rewriting_legacy_tasks() {
    let folder = tempdir().unwrap();
    {
        let mut app = Runtime::open(folder.path()).unwrap();
        send(
            &mut app,
            Action::AddTask {
                title: "Tarefa antiga".into(),
            },
            0,
        );
    }
    let path = folder.path().join("focivelo.sqlite3");
    {
        let db = rusqlite::Connection::open(&path).unwrap();
        db.execute_batch(
            "UPDATE app_state SET payload = json_remove(payload, '$.tasks[0].details');
            PRAGMA user_version = 1;",
        )
        .unwrap();
    }
    let app = Runtime::open(folder.path()).unwrap();
    assert_eq!(app.data().tasks[0].title, "Tarefa antiga");
    assert_eq!(app.data().tasks[0].details, Default::default());
    let db = rusqlite::Connection::open(&path).unwrap();
    let version: u32 = db
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert_eq!(version, 4);
}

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
fn corrections_and_deletion_of_manual_focus_persist_without_changing_timed_sessions() {
    let folder = tempdir().unwrap();
    let mut app = Runtime::open(folder.path()).unwrap();
    send(&mut app, Action::Start, 0);
    send(&mut app, Action::Finish, 1200);
    let timed = app.data().sessions[0].id;
    send(
        &mut app,
        Action::LogFocus {
            minutes: 15,
            ended_utc: clock(1200).utc,
            task_id: None,
        },
        1200,
    );
    let manual = app.data().sessions[1].id;
    send(
        &mut app,
        Action::EditManualFocus {
            id: manual,
            minutes: 20,
            ended_utc: clock(1200).utc,
            task_id: None,
        },
        1200,
    );
    assert!(
        app.dispatch(
            Action::DeleteManualFocus { id: timed },
            app.data().revision,
            clock(1200)
        )
        .is_err()
    );
    drop(app);
    let mut app = Runtime::open(folder.path()).unwrap();
    assert_eq!(app.data().sessions[1].active, 20 * 60_000);
    send(&mut app, Action::DeleteManualFocus { id: manual }, 1200);
    drop(app);
    let app = Runtime::open(folder.path()).unwrap();
    assert_eq!(app.data().sessions.len(), 1);
    assert_eq!(app.data().sessions[0].id, timed);
}

#[test]
fn version_three_database_and_backup_preserve_attribution_on_upgrade() {
    let folder = tempdir().unwrap();
    let mut backup: serde_json::Value;
    {
        let mut app = Runtime::open(folder.path()).unwrap();
        send(
            &mut app,
            Action::SaveTask {
                id: None,
                title: "Legacy task".into(),
                details: focus_core::TaskDetails {
                    project: Some("Legacy project".into()),
                    ..Default::default()
                },
            },
            0,
        );
        send(&mut app, Action::SelectTask { id: Some(1) }, 0);
        send(&mut app, Action::Start, 0);
        send(&mut app, Action::Finish, 2000);
        backup = serde_json::from_str(&app.export().unwrap()).unwrap();
    }
    {
        let db = rusqlite::Connection::open(folder.path().join("focivelo.sqlite3")).unwrap();
        db.execute_batch(
            "UPDATE sessions SET payload = json_remove(payload, '$.manual', '$.attribution');
            PRAGMA user_version = 3;",
        )
        .unwrap();
    }
    backup["schema_version"] = 3.into();
    backup["data"]["sessions"][0]
        .as_object_mut()
        .unwrap()
        .remove("attribution");
    backup["data"]["sessions"][0]
        .as_object_mut()
        .unwrap()
        .remove("manual");
    let mut app = Runtime::open(folder.path()).unwrap();
    let expected = app.data().sessions[0].attribution.clone().unwrap();
    assert_eq!(expected.project.as_deref(), Some("Legacy project"));
    let other = tempdir().unwrap();
    let mut restored = Runtime::open(other.path()).unwrap();
    restored
        .restore_backup(&backup.to_string(), 0, clock(2000))
        .unwrap();
    assert_eq!(
        restored.data().sessions[0].attribution.as_ref(),
        Some(&expected)
    );
    send(
        &mut app,
        Action::ArchiveTask {
            id: 1,
            archived: true,
        },
        2000,
    );
    send(&mut app, Action::DeleteTask { id: 1 }, 2000);
    drop(app);
    let app = Runtime::open(folder.path()).unwrap();
    assert_eq!(app.data().sessions[0].attribution.as_ref(), Some(&expected));
    assert_eq!(app.data().sessions[0].task_id, None);
}

#[test]
fn deleting_an_archived_task_preserves_sessions_and_detaches_the_active_timer() {
    let path = tempdir().unwrap();
    {
        let mut app = Runtime::open(path.path()).unwrap();
        send(
            &mut app,
            Action::AddTask {
                title: "Focus".into(),
            },
            0,
        );
        let id = app.data().tasks[0].id;
        assert_eq!(
            app.dispatch(Action::DeleteTask { id }, app.data().revision, clock(0))
                .unwrap_err(),
            "invalid"
        );
        send(&mut app, Action::SelectTask { id: Some(id) }, 0);
        send(&mut app, Action::Start, 0);
        send(&mut app, Action::Finish, 1500);
        send(
            &mut app,
            Action::SelectPhase {
                phase: Phase::Focus,
            },
            1500,
        );
        send(&mut app, Action::Start, 1500);
        send(&mut app, Action::Pause, 3000);
        send(&mut app, Action::ArchiveTask { id, archived: true }, 3000);
        send(&mut app, Action::DeleteTask { id }, 3000);
    }
    let app = Runtime::open(path.path()).unwrap();
    assert!(app.data().tasks.is_empty());
    assert_eq!(app.data().timer.status, Status::Paused);
    assert_eq!(app.data().timer.entry.as_ref().unwrap().task_id, None);
    assert_eq!(app.data().sessions.len(), 1);
    assert_eq!(app.data().sessions[0].active, 1500);
    assert_eq!(app.data().sessions[0].task_id, None);
    assert!(app.export().is_ok());
}

#[test]
fn sqlite_reopens_paused_session_and_persists_history_feedback_and_export() {
    let path = tempdir().unwrap();
    {
        let mut app = Runtime::open(path.path()).unwrap();
        send(
            &mut app,
            Action::AddTask {
                title: "Estudar".into(),
            },
            0,
        );
        send(&mut app, Action::SelectTask { id: Some(1) }, 0);
        send(&mut app, Action::Start, 0);
        send(&mut app, Action::Pause, 1200);
    }
    {
        let mut app = Runtime::open(path.path()).unwrap();
        assert_eq!(app.data().timer.status, Status::Paused);
        assert_eq!(app.snapshot(clock(10_000)).elapsed, 1200);
        send(&mut app, Action::Start, 10_000);
        send(&mut app, Action::Finish, 10_400);
        send(
            &mut app,
            Action::Rate {
                id: 2,
                focus: 4,
                fatigue: 3,
            },
            10_400,
        );
    }
    let app = Runtime::open(path.path()).unwrap();
    assert_eq!(app.data().sessions.len(), 1);
    let entry = &app.data().sessions[0];
    assert_eq!(entry.active, 1600);
    assert_eq!(entry.task_id, Some(1));
    assert_eq!(entry.feedback.unwrap().focus, 4);
    assert_eq!(app.data().timer.phase, Phase::Short);
    let json: serde_json::Value = serde_json::from_str(&app.export().unwrap()).unwrap();
    assert_eq!(json["schema_version"], 4);
    assert_eq!(json["data"]["sessions"][0]["id"], 2);
}

#[test]
fn crash_does_not_fabricate_time_or_duplicate_records() {
    let path = tempdir().unwrap();
    let mut app = Runtime::open(path.path()).unwrap();
    send(
        &mut app,
        Action::SelectMethod {
            method: Method::Free,
        },
        0,
    );
    send(&mut app, Action::Start, 0);
    send(&mut app, Action::Pause, 1500);
    send(&mut app, Action::Start, 1600);
    app.tick(clock(3500)).unwrap();
    assert_eq!(app.snapshot(clock(3500)).elapsed, 3400);
    assert!(Runtime::open(path.path()).is_err());
    drop(app);
    let mut app = Runtime::open(path.path()).unwrap();
    assert_eq!(app.data().timer.status, Status::Paused);
    assert!(app.data().timer.recovered);
    assert_eq!(app.snapshot(clock(60_000)).elapsed, 1500);
    let revision = app.data().revision;
    app.dispatch(Action::Finish, revision, clock(60_000))
        .unwrap();
    assert_eq!(
        app.dispatch(Action::Finish, revision, clock(60_000)).err(),
        Some("stale")
    );
    drop(app);
    let app = Runtime::open(path.path()).unwrap();
    assert_eq!(app.data().sessions.len(), 1);
    assert!(app.data().sessions[0].uncertain);
}

#[test]
fn failed_transaction_keeps_previous_state_and_can_retry() {
    let path = tempdir().unwrap();
    let mut app = Runtime::open(path.path()).unwrap();
    let connection = rusqlite::Connection::open(path.path().join("focivelo.sqlite3")).unwrap();
    connection.execute_batch(
        "CREATE TRIGGER fail_state BEFORE INSERT ON app_state BEGIN SELECT RAISE(ABORT, 'test failure'); END;"
    ).unwrap();
    assert_eq!(
        app.dispatch(Action::Start, 0, clock(0)).err(),
        Some("storage")
    );
    assert_eq!(app.data().revision, 0);
    assert_eq!(app.data().timer.status, Status::Ready);
    connection.execute_batch("DROP TRIGGER fail_state").unwrap();
    send(&mut app, Action::Start, 100);
    assert_eq!(app.data().timer.status, Status::Running);
}
