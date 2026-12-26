use focus_core::*;

const UTC: i64 = 1_780_000_000_000;

fn clock(ms: u64) -> Clock {
    Clock {
        mono: ms,
        utc: UTC + ms as i64,
    }
}

#[test]
fn selected_weekdays_and_batch_archive_survive_a_backup() {
    let mut engine = Engine::default();
    let details = TaskDetails {
        planned_for: Some("2028-12-29".into()),
        due_on: Some("2028-12-30".into()),
        repeat: Some(Repeat::Weekdays),
        repeat_days: 1 | (1 << 4),
        ..Default::default()
    };
    assert!(
        engine
            .apply(
                Action::SaveTask {
                    id: None,
                    title: "Invalid".into(),
                    details: TaskDetails {
                        repeat_days: 128,
                        ..details.clone()
                    }
                },
                clock(0)
            )
            .is_err()
    );
    engine
        .apply(
            Action::SaveTask {
                id: None,
                title: "Review".into(),
                details,
            },
            clock(0),
        )
        .unwrap();
    engine
        .apply(Action::CompleteTask { id: 1, done: true }, clock(0))
        .unwrap();
    assert_eq!(
        engine.data.tasks[1].details.planned_for.as_deref(),
        Some("2029-01-01")
    );
    assert_eq!(
        engine.data.tasks[1].details.due_on.as_deref(),
        Some("2029-01-02")
    );
    assert!(
        engine
            .apply(
                Action::ArchiveTasks {
                    ids: vec![1, 99],
                    archived: true
                },
                clock(0)
            )
            .is_err()
    );
    assert!(engine.data.tasks.iter().all(|task| !task.archived));
    engine
        .apply(Action::SelectTask { id: Some(2) }, clock(0))
        .unwrap();
    engine
        .apply(
            Action::ArchiveTasks {
                ids: vec![1, 2],
                archived: true,
            },
            clock(0),
        )
        .unwrap();
    assert_eq!(engine.data.selected, None);
    let mut restored =
        Engine::restore(decode_backup(&encode_backup(&engine.data).unwrap()).unwrap());
    assert!(restored.data.tasks.iter().all(|task| task.archived));
    restored
        .apply(
            Action::ArchiveTasks {
                ids: vec![1, 2],
                archived: false,
            },
            clock(0),
        )
        .unwrap();
    restored
        .apply(Action::SkipOccurrence { id: 2 }, clock(0))
        .unwrap();
    assert_eq!(
        restored.data.tasks[2].details.planned_for.as_deref(),
        Some("2029-01-05")
    );
    assert!(
        restored
            .apply(
                Action::ArchiveTasks {
                    ids: vec![2],
                    archived: false
                },
                clock(0)
            )
            .is_err()
    );
}

#[test]
fn recurring_tasks_roll_calendar_dates_and_never_duplicate_on_reopen() {
    for (repeat, next_day, next_due) in [
        (Repeat::Daily, "2028-02-29", "2028-03-01"),
        (Repeat::Weekly, "2028-03-06", "2028-03-07"),
    ] {
        let mut engine = Engine::default();
        let mut send = |action| engine.apply(action, clock(0)).unwrap();
        send(Action::SaveTask {
            id: None,
            title: "Review".into(),
            details: TaskDetails {
                planned_for: Some("2028-02-28".into()),
                due_on: Some("2028-02-29".into()),
                repeat: Some(repeat),
                priority: Some(Priority::High),
                notes: Some("Context".into()),
                subtasks: vec![Subtask {
                    title: "Read".into(),
                    done: true,
                }],
                ..TaskDetails::default()
            },
        });
        send(Action::CompleteTask { id: 1, done: true });
        send(Action::CompleteTask { id: 1, done: false });
        send(Action::CompleteTask { id: 1, done: true });
        send(Action::SkipOccurrence { id: 2 });
        assert_eq!(engine.data.tasks.len(), 3);
        let skipped = &engine.data.tasks[1];
        assert!(skipped.skipped && skipped.archived);
        assert!(!skipped.details.subtasks[0].done);
        assert_eq!(skipped.details.planned_for.as_deref(), Some(next_day));
        assert_eq!(skipped.details.due_on.as_deref(), Some(next_due));
        assert_eq!(skipped.details.notes.as_deref(), Some("Context"));
        assert!(!engine.data.tasks[2].done);
        assert!(decode_backup(&encode_backup(&engine.data).unwrap()).is_ok());
    }
}

#[test]
fn manual_focus_preserves_history_and_leaves_the_timer_and_recommendations_alone() {
    let mut engine = Engine::default();
    let mut send = |action, ms| engine.apply(action, clock(ms)).unwrap();
    send(
        Action::SaveTask {
            id: None,
            title: "Original task".into(),
            details: TaskDetails {
                project: Some("Original project".into()),
                ..TaskDetails::default()
            },
        },
        0,
    );
    send(Action::SelectTask { id: Some(1) }, 0);
    send(Action::SetAdaptation { enabled: true }, 0);
    send(Action::Start, 0);
    send(
        Action::LogFocus {
            minutes: 15,
            ended_utc: UTC,
            task_id: Some(1),
        },
        100,
    );
    send(
        Action::SaveTask {
            id: Some(1),
            title: "Renamed task".into(),
            details: TaskDetails {
                project: Some("New project".into()),
                ..TaskDetails::default()
            },
        },
        100,
    );
    send(
        Action::ArchiveTask {
            id: 1,
            archived: true,
        },
        100,
    );
    send(Action::DeleteTask { id: 1 }, 100);
    send(Action::Finish, 1_500);
    assert_eq!(engine.data.completed_in_cycle, 0);
    assert_eq!(engine.data.sessions.len(), 2);
    assert!(engine.data.sessions[0].manual && !engine.data.sessions[1].manual);
    for row in &engine.data.sessions {
        assert_eq!(row.task_id, None);
        let label = row.attribution.as_ref().unwrap();
        assert_eq!(label.task, "Original task");
        assert_eq!(label.project.as_deref(), Some("Original project"));
    }
    assert_eq!(
        engine.apply(
            Action::Rate {
                id: engine.data.sessions[0].id,
                focus: 5,
                fatigue: 1
            },
            clock(2000)
        ),
        Err("invalid")
    );
    assert!(decode_backup(&encode_backup(&engine.data).unwrap()).is_ok());
}

#[test]
fn proposal_is_applied_only_to_its_revision_and_expected_task() {
    let mut engine = Engine::default();
    let apply = |engine: &mut Engine, revision, change| {
        engine.apply(Action::ApplyTaskProposal { revision, change }, clock(0))
    };
    apply(
        &mut engine,
        0,
        ProposedTaskChange::Create {
            title: "Original".into(),
        },
    )
    .unwrap();
    assert!(
        apply(
            &mut engine,
            0,
            ProposedTaskChange::Create {
                title: "Duplicate".into()
            }
        )
        .is_err()
    );
    assert!(
        apply(
            &mut engine,
            1,
            ProposedTaskChange::Complete {
                id: 1,
                expected_title: "Wrong".into()
            }
        )
        .is_err()
    );
    apply(
        &mut engine,
        1,
        ProposedTaskChange::Rename {
            id: 1,
            expected_title: "Original".into(),
            title: "Reviewed".into(),
        },
    )
    .unwrap();
    assert_eq!(engine.data.tasks.len(), 1);
    assert_eq!(engine.data.tasks[0].title, "Reviewed");
}

#[test]
fn task_edits_normalize_details_atomically_and_preserve_the_active_link() {
    let mut engine = Engine::default();
    engine
        .apply(
            Action::SaveTask {
                id: None,
                title: "  Capítulo 1 ".into(),
                details: TaskDetails {
                    planned_for: Some("2028-02-29".into()),
                    project: Some(" Vestibular ".into()),
                    tags: vec![" revisão ".into(), "Revisão".into(), "matemática".into()],
                    estimate_minutes: Some(45),
                    ..TaskDetails::default()
                },
            },
            clock(0),
        )
        .unwrap();
    let normalized = engine.data.tasks[0].details.clone();
    assert_eq!(normalized.project.as_deref(), Some("Vestibular"));
    assert_eq!(normalized.tags, ["revisão", "matemática"]);
    assert_eq!(normalized.planned_for.as_deref(), Some("2028-02-29"));
    assert_eq!(engine.data.tasks[0].title, "Capítulo 1");
    let revision = engine.data.revision;
    for details in [
        TaskDetails {
            planned_for: Some("2026-02-29".into()),
            ..normalized.clone()
        },
        TaskDetails {
            planned_for: Some("2026-2-01".into()),
            ..normalized.clone()
        },
        TaskDetails {
            estimate_minutes: Some(0),
            ..normalized.clone()
        },
        TaskDetails {
            tags: vec!["uma,duas".into()],
            ..normalized.clone()
        },
    ] {
        assert_eq!(
            engine.apply(
                Action::SaveTask {
                    id: Some(1),
                    title: "Mudança inválida".into(),
                    details,
                },
                clock(0)
            ),
            Err("invalid")
        );
        assert_eq!(engine.data.revision, revision);
        assert_eq!(engine.data.tasks[0].title, "Capítulo 1");
        assert_eq!(engine.data.tasks[0].details, normalized);
    }

    engine
        .apply(Action::SelectTask { id: Some(1) }, clock(0))
        .unwrap();
    engine.apply(Action::Start, clock(0)).unwrap();
    engine
        .apply(
            Action::SaveTask {
                id: Some(1),
                title: "Capítulo revisado".into(),
                details: normalized,
            },
            clock(600),
        )
        .unwrap();
    engine.apply(Action::Finish, clock(1000)).unwrap();
    assert_eq!(engine.data.sessions[0].task_id, Some(1));
    assert_eq!(engine.data.tasks[0].title, "Capítulo revisado");
}

#[test]
fn goals_are_validated_per_context_and_independent_of_learning_and_timer() {
    let mut engine = Engine::default();
    let goals = WeeklyGoals {
        focus_days: Some(3),
        breaks: Some(5),
    };
    engine.apply(Action::Start, clock(0)).unwrap();
    engine
        .apply(
            Action::SetWeeklyGoals {
                context: Context::Study,
                goals,
            },
            clock(0),
        )
        .unwrap();
    assert_eq!(engine.data.timer.status, Status::Running);
    assert_eq!(engine.plan(), Plan::default());
    assert_eq!(engine.data.context, Context::Work);
    assert_eq!(engine.assess_rhythm(UTC).0, RhythmStatus::Disabled);
    assert_eq!(
        engine.apply(
            Action::SetWeeklyGoals {
                context: Context::Study,
                goals: WeeklyGoals {
                    focus_days: Some(8),
                    breaks: None
                },
            },
            clock(0)
        ),
        Err("invalid")
    );
    assert_eq!(engine.data.rhythms[0].goals, goals);
    engine.apply(Action::Reset, clock(0)).unwrap();
    engine
        .apply(
            Action::SelectContext {
                context: Context::Study,
            },
            clock(0),
        )
        .unwrap();
    engine.apply(Action::ResetRhythm, clock(0)).unwrap();
    assert_eq!(engine.data.rhythms[0].goals, goals);
    engine
        .apply(Action::SetAdaptation { enabled: true }, clock(0))
        .unwrap();
    assert_eq!(
        engine.assess_rhythm(UTC).0,
        RhythmStatus::Learning {
            samples: 0,
            days: 0
        }
    );
}
