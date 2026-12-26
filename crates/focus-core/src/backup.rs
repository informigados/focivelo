use super::tasks::{MAX_TASKS, task_title};
use super::*;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub const MAX_BACKUP_BYTES: usize = 16 * 1024 * 1024;
const SCHEMA_VERSION: u64 = 4;
const MAX_SAFE_ID: u64 = (1 << 53) - 1_000_000;
const MAX_DATE: i64 = 8_640_000_000_000_000;

#[derive(Serialize)]
struct Backup<'a> {
    schema_version: u64,
    data: &'a Data,
}

pub fn encode_backup(data: &Data) -> Result<String, &'static str> {
    serde_json::to_string_pretty(&Backup {
        schema_version: SCHEMA_VERSION,
        data,
    })
    .map_err(|_| "storage")
}

pub fn decode_backup(input: &str) -> Result<Data, &'static str> {
    if input.len() > MAX_BACKUP_BYTES {
        return Err("backup_size");
    }
    let root: Value =
        serde_json::from_str(input.trim_start_matches('\u{feff}')).map_err(|_| "backup_invalid")?;
    let payload = match root.get("schema_version") {
        Some(version) if matches!(version.as_u64(), Some(1..=SCHEMA_VERSION)) => {
            root.get("data").ok_or("backup_invalid")?
        }
        Some(_) => return Err("backup_version"),
        None => &root,
    };
    for field in [
        "revision",
        "serial",
        "method",
        "context",
        "preferences",
        "tasks",
        "selected",
        "timer",
        "completed_in_cycle",
        "rhythms",
    ] {
        if payload.get(field).is_none() {
            return Err("backup_invalid");
        }
    }
    let mut data = Data::deserialize(payload).map_err(|_| "backup_invalid")?;
    data.sessions.sort_unstable_by_key(|session| session.id);
    data.validate_backup()?;
    Ok(data)
}

impl Engine {
    pub fn replacement(&self, input: &str, expected: u64) -> Result<Self, &'static str> {
        if expected != self.data.revision {
            return Err("stale");
        }
        self.require_idle()?;
        let mut data = decode_backup(input)?;
        let local = &self.data.preferences;
        data.preferences.notifications = local.notifications;
        data.preferences.minimize = local.minimize;
        data.preferences.adaptation = local.adaptation;
        data.revision = expected;
        let mut next = Engine::restore(data);
        next.data.revision = expected + 1;
        Ok(next)
    }
}

impl Plan {
    pub(super) fn valid_custom(self) -> bool {
        (5..=90).contains(&self.focus)
            && (1..=30).contains(&self.short)
            && (1..=30).contains(&self.long)
            && (1..=8).contains(&self.cycles)
    }

    fn valid_adaptive(self) -> bool {
        (10..=60).contains(&self.focus)
            && (3..=20).contains(&self.short)
            && self.long == 15
            && self.cycles == 4
    }
}

impl Data {
    fn validate_backup(&self) -> Result<(), &'static str> {
        let invalid = "backup_invalid";
        if self.serial > MAX_SAFE_ID
            || self.tasks.len() > MAX_TASKS
            || self.rhythms.len() > 3
            || !self.preferences.custom.valid_custom()
            || self
                .preferences
                .daily_goal
                .is_some_and(|goal| !goal.valid())
            || self.completed_in_cycle >= 8
        {
            return Err(invalid);
        }

        let mut ids = HashSet::new();
        let mut register = |id| id > 0 && id <= self.serial && ids.insert(id);
        let mut tasks = HashMap::new();
        let mut occurrences = HashSet::new();
        for task in &self.tasks {
            if !register(task.id)
                || task_title(&task.title) != Ok(task.title.clone())
                || !task.details.valid()
                || (task.details.repeat.is_some() && task.occurrence.is_none())
                || (task.skipped && (!task.archived || task.done || task.occurrence.is_none()))
                || task.occurrence.as_ref().is_some_and(|entry| {
                    entry.series == 0
                        || entry.series > task.id
                        || !tasks::valid_day(&entry.day)
                        || !occurrences.insert((entry.series, entry.day.as_str()))
                })
            {
                return Err(invalid);
            }
            tasks.insert(task.id, task);
        }
        if self
            .selected
            .is_some_and(|id| tasks.get(&id).is_none_or(|task| task.done || task.archived))
        {
            return Err(invalid);
        }

        let mut history = HashMap::new();
        for session in &self.sessions {
            if !register(session.id) || !valid_session(session, &tasks, &history, false) {
                return Err(invalid);
            }
            if !session.manual {
                history.insert(session.id, session.phase);
            }
        }
        if self.timer.after_focus.is_some_and(|id| {
            self.timer.phase == Phase::Focus || history.get(&id) != Some(&Phase::Focus)
        }) || self.timer.free_break.is_some_and(|value| {
            self.method != Method::Free
                || self.timer.phase != Phase::Short
                || !(1..=20).contains(&value)
        }) {
            return Err(invalid);
        }
        match &self.timer.entry {
            Some(entry)
                if self.timer.status != Status::Ready
                    && entry.phase == self.timer.phase
                    && entry.method == self.method
                    && entry.context == self.context
                    && entry.after_focus == self.timer.after_focus
                    && register(entry.id)
                    && valid_session(entry, &tasks, &history, true) => {}
            None if self.timer.status == Status::Ready => {}
            _ => return Err(invalid),
        }
        let mut contexts = Vec::new();
        for rhythm in &self.rhythms {
            if contexts.contains(&rhythm.context)
                || !rhythm.goals.valid()
                || !rhythm.plan.valid_adaptive()
                || (rhythm.reset_at != i64::MIN && !valid_date(rhythm.reset_at))
            {
                return Err(invalid);
            }
            contexts.push(rhythm.context);
            for (index, suggestion) in rhythm.log.iter().enumerate() {
                if !register(suggestion.id)
                    || !valid_suggestion(suggestion)
                    || (suggestion.accepted.is_none() && index + 1 != rhythm.log.len())
                {
                    return Err(invalid);
                }
            }
        }
        Ok(())
    }
}

pub(super) fn valid_date(date: i64) -> bool {
    (-MAX_DATE..=MAX_DATE).contains(&date)
}

fn valid_session(
    session: &Session,
    tasks: &HashMap<u64, &Task>,
    history: &HashMap<u64, Phase>,
    active: bool,
) -> bool {
    let valid_duration = match (session.phase, session.planned) {
        (Phase::Focus, None) => session.method == Method::Free && session.active <= MAX_SAFE_ID,
        (phase, Some(planned)) => {
            let limits = if phase == Phase::Focus {
                5..=90
            } else {
                1..=30
            };
            (phase != Phase::Focus || session.method != Method::Free)
                && planned.is_multiple_of(MINUTE)
                && limits.contains(&(planned / MINUTE))
                && session.active <= planned
        }
        _ => false,
    };
    valid_duration
        && (!session.manual
            || (!active
                && session.phase == Phase::Focus
                && session.planned.is_none()
                && session.active > 0
                && session.active <= 1440 * MINUTE
                && session.active.is_multiple_of(MINUTE)
                && session.ended_utc.checked_sub(session.started_utc)
                    == Some(session.active as i64)
                && session.feedback.is_none()
                && !session.uncertain))
        && session.attribution.as_ref().is_none_or(|value| {
            session.phase == Phase::Focus
                && task_title(&value.task).as_deref() == Ok(value.task.as_str())
                && value.project.as_ref().is_none_or(|project| {
                    tasks::clean_text(project, 48).as_deref() == Ok(project.as_str())
                })
        })
        && valid_date(session.started_utc)
        && valid_date(session.ended_utc)
        && session.ended_utc >= session.started_utc
        && (active || session.active > 0)
        && (session.result != ResultKind::Completed
            || (!active && session.planned == Some(session.active)))
        && session
            .task_id
            .is_none_or(|id| session.phase == Phase::Focus && tasks.contains_key(&id))
        && session.after_focus.is_none_or(|id| {
            session.phase != Phase::Focus
                && id < session.id
                && history.get(&id) == Some(&Phase::Focus)
        })
        && session.feedback.is_none_or(|feedback| {
            !active
                && session.phase == Phase::Focus
                && (1..=5).contains(&feedback.focus)
                && (1..=5).contains(&feedback.fatigue)
        })
}

fn valid_suggestion(suggestion: &Suggestion) -> bool {
    suggestion.version == 1
        && valid_date(suggestion.created)
        && suggestion.decided.is_none_or(valid_date)
        && suggestion.accepted.is_some() == suggestion.decided.is_some()
        && suggestion.previous.valid_adaptive()
        && suggestion.proposal.valid_adaptive()
        && (5..=8).contains(&suggestion.samples)
        && (3..=suggestion.samples).contains(&suggestion.days)
        && (1.0..=5.0).contains(&suggestion.focus)
        && (1.0..=5.0).contains(&suggestion.fatigue)
        && suggestion.interrupted <= suggestion.samples
        && suggestion.completed <= suggestion.samples
        && suggestion.interrupted + suggestion.completed == suggestion.samples
        && suggestion.expected_breaks == suggestion.samples
        && suggestion.breaks <= suggestion.expected_breaks
}
