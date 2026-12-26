use focus_core::*;

const BASE: i64 = 1_780_000_000_000;

fn clock(ms: u64) -> Clock {
    Clock {
        mono: ms,
        utc: BASE + ms as i64,
    }
}

fn apply(engine: &mut Engine, action: Action, now: u64) {
    engine.tick(clock(now));
    engine.apply(action, clock(now)).unwrap();
}

fn advance(engine: &mut Engine, from: u64, until: u64) -> usize {
    let mut finishes = 0;
    let mut time = from;
    while time < until {
        time = (time + HEARTBEAT).min(until);
        finishes += usize::from(engine.tick(clock(time)));
    }
    finishes
}

#[test]
fn pause_resume_uses_exact_active_time_and_completion_is_idempotent() {
    let mut engine = Engine::default();
    apply(
        &mut engine,
        Action::SelectMethod {
            method: Method::Light,
        },
        0,
    );
    apply(&mut engine, Action::Start, 100);
    apply(&mut engine, Action::Pause, 2477);
    assert_eq!(engine.snapshot(clock(900_000)).elapsed, 2377);
    apply(&mut engine, Action::Start, 950_000);
    let deadline = 950_000 + 12 * MINUTE - 2377;
    assert_eq!(advance(&mut engine, 950_000, deadline - 1), 0);
    assert!(engine.tick(clock(deadline)));
    assert!(!engine.tick(clock(deadline + 20)));
    assert_eq!(engine.data.sessions.len(), 1);
    assert_eq!(engine.data.sessions[0].active, 12 * MINUTE);
    assert_eq!(engine.data.timer.phase, Phase::Short);
    assert_eq!(engine.data.timer.status, Status::Ready);
}

#[test]
fn long_break_is_explicit_and_late_wakes_do_not_chain() {
    let mut engine = Engine::default();
    apply(
        &mut engine,
        Action::SetCustom {
            plan: Plan {
                focus: 5,
                short: 1,
                long: 3,
                cycles: 1,
            },
        },
        0,
    );
    apply(&mut engine, Action::Start, 0);
    assert_eq!(advance(&mut engine, 0, 5 * MINUTE), 1);
    assert_eq!(engine.data.timer.phase, Phase::Long);
    assert_eq!(engine.data.timer.status, Status::Ready);
    assert_eq!(advance(&mut engine, 5 * MINUTE, 9 * MINUTE), 0);
    apply(&mut engine, Action::Start, 9 * MINUTE);
    assert_eq!(advance(&mut engine, 9 * MINUTE, 12 * MINUTE), 1);
    assert_eq!(engine.data.timer.phase, Phase::Focus);
    assert_eq!(
        engine.data.sessions[1].after_focus,
        Some(engine.data.sessions[0].id)
    );
}

#[test]
fn clock_jump_and_suspend_cut_time_at_last_heartbeat() {
    for (mono, utc) in [
        (3500, BASE + 62_000),
        (3500, BASE - 30_000),
        (64_000, BASE + 64_000),
    ] {
        let mut engine = Engine::default();
        apply(&mut engine, Action::Start, 1000);
        engine.tick(clock(3000));
        assert!(!engine.tick(Clock { mono, utc }));
        assert_eq!(engine.data.timer.status, Status::Paused);
        assert_eq!(engine.snapshot(clock(65_000)).elapsed, 2000);
        assert!(engine.data.timer.recovered);
        assert!(engine.data.sessions.is_empty());
        apply(&mut engine, Action::Finish, 65_000);
        assert!(engine.data.sessions[0].uncertain);
        assert_eq!(engine.data.sessions[0].active, 2000);
    }
}

#[test]
fn reset_discards_and_free_mode_suggests_a_bounded_break() {
    let mut engine = Engine::default();
    apply(
        &mut engine,
        Action::SelectMethod {
            method: Method::Free,
        },
        0,
    );
    apply(&mut engine, Action::Start, 0);
    advance(&mut engine, 0, 10 * MINUTE);
    apply(&mut engine, Action::Finish, 10 * MINUTE);
    assert_eq!(engine.planned(Phase::Short), Some(2 * MINUTE));
    assert_eq!(engine.data.sessions[0].active, 10 * MINUTE);
    apply(&mut engine, Action::Start, 10 * MINUTE);
    apply(&mut engine, Action::Reset, 10 * MINUTE + 100);
    assert_eq!(engine.data.sessions.len(), 1);
    assert_eq!(engine.snapshot(clock(11 * MINUTE)).elapsed, 0);
}

#[test]
fn task_link_is_snapshotted_and_active_edits_are_rejected() {
    let mut engine = Engine::default();
    apply(
        &mut engine,
        Action::AddTask {
            title: " Reading ".into(),
        },
        0,
    );
    apply(&mut engine, Action::SelectTask { id: Some(1) }, 0);
    apply(&mut engine, Action::Start, 0);
    apply(&mut engine, Action::CompleteTask { id: 1, done: true }, 800);
    assert!(
        engine
            .apply(
                Action::SelectMethod {
                    method: Method::Deep
                },
                clock(900)
            )
            .is_err()
    );
    assert!(engine.apply(Action::Start, clock(900)).is_err());
    apply(&mut engine, Action::Finish, 1200);
    assert_eq!(engine.data.sessions[0].task_id, Some(1));
    assert_eq!(engine.data.sessions[0].result, ResultKind::Interrupted);
    assert_eq!(engine.data.selected, None);
}

fn seed_rhythm(engine: &mut Engine, fatigue: u8, break_count: usize) {
    const DAY: i64 = 86_400_000;
    for i in 0..5 {
        let timestamp = BASE - (i % 3 + 1) * DAY;
        let session = Session {
            id: i as u64 + 1,
            phase: Phase::Focus,
            context: Context::Work,
            method: Method::Adaptive,
            task_id: None,
            planned: Some(25 * MINUTE),
            active: 25 * MINUTE,
            started_utc: timestamp - 25 * MINUTE as i64,
            ended_utc: timestamp,
            result: ResultKind::Completed,
            uncertain: false,
            feedback: Some(Feedback { focus: 4, fatigue }),
            after_focus: None,
            attribution: None,
            manual: false,
        };
        engine.data.sessions.push(session.clone());
        if (i as usize) < break_count {
            engine.data.sessions.push(Session {
                id: 10 + i as u64,
                phase: Phase::Short,
                after_focus: Some(session.id),
                feedback: None,
                ..session
            });
        }
    }
    engine.data.serial = 20;
}

#[test]
fn adaptations_require_feedback_consent_and_explicit_approval_and_can_be_undone() {
    let mut engine = Engine::default();
    seed_rhythm(&mut engine, 4, 0);
    assert!(engine.suggestion(BASE).is_none());
    apply(&mut engine, Action::SetAdaptation { enabled: true }, 0);
    let suggestion = engine.suggestion(BASE).unwrap();
    assert_eq!(
        (suggestion.proposal.focus, suggestion.proposal.short),
        (21, 7)
    );
    assert_eq!(engine.plan(), Plan::default());
    apply(&mut engine, Action::SaveSuggestion, 0);
    assert_eq!(engine.plan(), Plan::default());
    let id = engine.suggestion(BASE).unwrap().id;
    apply(&mut engine, Action::Decide { id, accept: true }, 0);
    assert_eq!(engine.plan(), suggestion.proposal);
    assert!(engine.suggestion(BASE + 1000).is_none());
    assert_eq!(engine.assess_rhythm(BASE + 1000).0, RhythmStatus::Cooldown);
    apply(&mut engine, Action::UndoRhythm, 1000);
    assert_eq!(engine.plan(), Plan::default());
    assert!(engine.suggestion(BASE + 1000).is_none());
}

#[test]
fn increasing_focus_requires_completed_breaks_and_excludes_uncertain_samples() {
    let mut engine = Engine::default();
    seed_rhythm(&mut engine, 2, 3);
    apply(&mut engine, Action::SetAdaptation { enabled: true }, 0);
    assert!(engine.suggestion(BASE).is_none());
    assert_eq!(engine.assess_rhythm(BASE).0, RhythmStatus::Steady);
    let focus = engine
        .data
        .sessions
        .iter()
        .find(|s| s.id == 4)
        .unwrap()
        .clone();
    engine.data.sessions.push(Session {
        id: 18,
        phase: Phase::Short,
        after_focus: Some(4),
        ..focus
    });
    assert_eq!(engine.suggestion(BASE).unwrap().proposal.focus, 28);
    engine.data.sessions[0].uncertain = true;
    assert!(engine.suggestion(BASE).is_none());
    apply(
        &mut engine,
        Action::SelectContext {
            context: Context::Study,
        },
        0,
    );
    assert!(engine.suggestion(BASE).is_none());
}

#[test]
fn undo_invalidates_a_later_proposal_based_on_the_discarded_plan() {
    let mut engine = Engine::default();
    seed_rhythm(&mut engine, 4, 0);
    apply(&mut engine, Action::SetAdaptation { enabled: true }, 0);
    apply(&mut engine, Action::SaveSuggestion, 0);
    let first = engine.suggestion(BASE).unwrap().id;
    apply(
        &mut engine,
        Action::Decide {
            id: first,
            accept: true,
        },
        0,
    );

    let time = 3 * 86_400_000;
    apply(&mut engine, Action::SaveSuggestion, time);
    let pending = engine.suggestion(clock(time).utc).unwrap();
    assert_eq!(pending.previous, engine.plan());
    apply(&mut engine, Action::UndoRhythm, time + 1);
    assert_eq!(engine.plan(), Plan::default());
    assert_eq!(
        engine.data.rhythms[0].log.last().unwrap().accepted,
        Some(false)
    );
    assert_eq!(
        engine.apply(
            Action::Decide {
                id: pending.id,
                accept: true
            },
            clock(time + 2)
        ),
        Err("invalid")
    );
}
