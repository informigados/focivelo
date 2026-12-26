use focus_core::*;

const UTC: i64 = 1_780_000_000_000;

fn clock(ms: u64) -> Clock {
    Clock {
        mono: ms,
        utc: UTC + ms as i64,
    }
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
