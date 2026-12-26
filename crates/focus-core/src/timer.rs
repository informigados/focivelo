use super::*;
pub const MINUTE: u64 = 60_000;
pub const HEARTBEAT: u64 = 2_000;
const MAX_GAP: u64 = 5_000;
const CLOCK_TOLERANCE: u64 = 1_500;

pub(super) fn free_break(active: u64) -> u64 {
    (active / (5 * MINUTE)).clamp(1, 20)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    #[default]
    Focus,
    Short,
    Long,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    #[default]
    Ready,
    Running,
    Paused,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResultKind {
    Completed,
    Interrupted,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Feedback {
    pub focus: u8,
    pub fatigue: u8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Session {
    pub id: u64,
    pub phase: Phase,
    pub context: Context,
    pub method: Method,
    pub task_id: Option<u64>,
    pub planned: Option<u64>,
    pub active: u64,
    pub started_utc: i64,
    pub ended_utc: i64,
    pub result: ResultKind,
    pub uncertain: bool,
    pub feedback: Option<Feedback>,
    pub after_focus: Option<u64>,
    #[serde(default)]
    pub attribution: Option<Attribution>,
    #[serde(default)]
    pub manual: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Attribution {
    pub task: String,
    pub project: Option<String>,
}

impl From<&Task> for Attribution {
    fn from(task: &Task) -> Self {
        Self {
            task: task.title.clone(),
            project: task.details.project.clone(),
        }
    }
}

impl Data {
    /// Older releases retained only the live task link.
    pub fn backfill_attribution(&mut self) -> bool {
        let mut changed = false;
        let tasks: std::collections::HashMap<_, _> =
            self.tasks.iter().map(|task| (task.id, task)).collect();
        for session in self.sessions.iter_mut().chain(self.timer.entry.iter_mut()) {
            if session.attribution.is_none()
                && let Some(task) = session.task_id.and_then(|id| tasks.get(&id))
            {
                session.attribution = Some(Attribution::from(*task));
                changed = true;
            }
        }
        changed
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Timer {
    pub phase: Phase,
    pub status: Status,
    pub entry: Option<Session>,
    pub recovered: bool,
    pub after_focus: Option<u64>,
    pub free_break: Option<u64>,
    pub last_result: Option<ResultKind>,
}

#[derive(Clone, Copy)]
pub(super) struct Running {
    start: u64,
    last: Clock,
}

impl Engine {
    pub fn is_running(&self) -> bool {
        self.running.is_some()
    }

    pub fn wake_after(&self, now: Clock) -> Option<u64> {
        self.running?;
        Some(self.planned(self.data.timer.phase).map_or(HEARTBEAT, |ms| {
            ms.saturating_sub(self.elapsed(now)).clamp(1, HEARTBEAT)
        }))
    }

    pub fn elapsed(&self, now: Clock) -> u64 {
        let Some(entry) = &self.data.timer.entry else {
            return 0;
        };
        let extra = self.running.map_or(0, |r| now.mono.saturating_sub(r.start));
        entry
            .active
            .saturating_add(extra)
            .min(entry.planned.unwrap_or(u64::MAX))
    }

    // Returns true only for an on-time natural completion.
    pub fn needs_transition(&self, now: Clock) -> bool {
        let Some(r) = self.running else {
            return false;
        };
        self.gap(r, now)
            || self
                .planned(self.data.timer.phase)
                .is_some_and(|ms| self.elapsed(now) >= ms)
    }

    fn gap(&self, r: Running, now: Clock) -> bool {
        let mono_gap = now.mono.saturating_sub(r.last.mono);
        let wall_gap = now.utc.saturating_sub(r.last.utc);
        now.mono < r.last.mono
            || mono_gap > MAX_GAP
            || wall_gap < 0
            || wall_gap.abs_diff(mono_gap as i64) > CLOCK_TOLERANCE
    }

    pub fn tick(&mut self, now: Clock) -> bool {
        let Some(r) = self.running else {
            return false;
        };
        if self.gap(r, now) {
            self.pause(r.last, true);
            self.data.revision += 1;
            return false;
        }

        if self
            .planned(self.data.timer.phase)
            .is_some_and(|ms| self.elapsed(now) >= ms)
        {
            self.finish(now, true);
            self.data.revision += 1;
            return true;
        }
        if let Some(r) = &mut self.running {
            r.last = now;
        }
        false
    }

    pub fn planned(&self, phase: Phase) -> Option<u64> {
        if self.data.timer.phase == phase
            && let Some(entry) = &self.data.timer.entry
        {
            return entry.planned;
        }
        let plan = self.plan();
        match phase {
            Phase::Focus if self.data.method == Method::Free => None,
            Phase::Focus => Some(u64::from(plan.focus) * MINUTE),
            Phase::Short => {
                Some(self.data.timer.free_break.unwrap_or(u64::from(plan.short)) * MINUTE)
            }
            Phase::Long => Some(u64::from(plan.long) * MINUTE),
        }
    }

    pub fn next_phase(&self) -> Phase {
        if self.data.timer.phase != Phase::Focus {
            return Phase::Focus;
        }
        if self.data.method != Method::Free
            && self.data.completed_in_cycle + 1 >= self.plan().cycles
        {
            Phase::Long
        } else {
            Phase::Short
        }
    }

    pub(super) fn start(&mut self, now: Clock) -> Result<(), &'static str> {
        if self.is_running() {
            return Err("busy");
        }
        let phase = self.data.timer.phase;
        if self.data.timer.entry.is_none() {
            let task_id = if phase == Phase::Focus {
                self.data.selected
            } else {
                None
            };
            let attribution = task_id
                .and_then(|id| self.data.tasks.iter().find(|task| task.id == id))
                .map(Attribution::from);
            self.data.timer.entry = Some(Session {
                id: self.id(),
                phase,
                context: self.data.context,
                method: self.data.method,
                task_id,
                attribution,
                manual: false,
                planned: self.planned(phase),
                active: 0,
                started_utc: now.utc,
                ended_utc: now.utc,
                result: ResultKind::Interrupted,
                uncertain: false,
                feedback: None,
                after_focus: self.data.timer.after_focus,
            });
        }
        self.data.timer.status = Status::Running;
        self.data.timer.recovered = false;
        self.data.timer.last_result = None;
        self.running = Some(Running {
            start: now.mono,
            last: now,
        });
        Ok(())
    }

    pub(super) fn manual_session_index(&self, id: u64) -> Result<usize, &'static str> {
        self.data
            .sessions
            .iter()
            .position(|row| row.id == id && row.manual)
            .ok_or("invalid")
    }

    pub(super) fn save_manual_focus(
        &mut self,
        id: Option<u64>,
        minutes: u16,
        ended: i64,
        task_id: Option<u64>,
        now: Clock,
    ) -> Result<(), &'static str> {
        let active = u64::from(minutes) * MINUTE;
        let start = ended.checked_sub(active as i64).ok_or("invalid")?;
        if !(1..=1440).contains(&minutes)
            || ended > now.utc
            || !crate::backup::valid_date(start)
            || !crate::backup::valid_date(ended)
        {
            return Err("invalid");
        }
        let index = id.map(|id| self.manual_session_index(id)).transpose()?;
        let existing = index.map(|index| &self.data.sessions[index]);
        let attribution = if let Some(existing) = existing.filter(|row| row.task_id == task_id) {
            existing.attribution.clone()
        } else {
            task_id
                .map(|id| {
                    self.data
                        .tasks
                        .iter()
                        .find(|task| task.id == id)
                        .map(Attribution::from)
                        .ok_or("invalid")
                })
                .transpose()?
        };
        if let Some(index) = index {
            let row = &mut self.data.sessions[index];
            row.task_id = task_id;
            row.attribution = attribution;
            row.started_utc = start;
            row.ended_utc = ended;
            row.active = active;
            return Ok(());
        }
        let id = self.id();
        self.data.sessions.push(Session {
            id,
            phase: Phase::Focus,
            context: self.data.context,
            method: Method::Free,
            task_id,
            attribution,
            manual: true,
            planned: None,
            active,
            started_utc: start,
            ended_utc: ended,
            result: ResultKind::Interrupted,
            uncertain: false,
            feedback: None,
            after_focus: None,
        });
        Ok(())
    }

    pub(super) fn pause(&mut self, at: Clock, uncertain: bool) {
        if !self.is_running() {
            return;
        }
        let active = self.elapsed(at);
        if let Some(entry) = &mut self.data.timer.entry {
            entry.active = active;
            entry.uncertain |= uncertain;
        }
        self.data.timer.status = Status::Paused;
        self.data.timer.recovered = uncertain;
        self.running = None;
    }

    pub(super) fn select_phase(&mut self, phase: Phase) {
        self.running = None;
        self.data.timer = Timer {
            phase,
            ..Timer::default()
        };
    }

    pub(super) fn reset_stage(&mut self) {
        self.running = None;
        self.data.timer.entry = None;
        self.data.timer.status = Status::Ready;
        self.data.timer.recovered = false;
        self.data.timer.last_result = None;
    }

    pub(super) fn finish(&mut self, now: Clock, natural: bool) {
        let active = self.elapsed(now);
        let Some(mut entry) = self.data.timer.entry.take() else {
            return;
        };
        let focus = entry.phase == Phase::Focus;
        let next = if focus && !natural {
            Phase::Short
        } else {
            self.next_phase()
        };
        let free = focus && entry.planned.is_none();
        entry.active = active;
        entry.ended_utc = now.utc.max(entry.started_utc);
        entry.result = if natural {
            ResultKind::Completed
        } else {
            ResultKind::Interrupted
        };
        let result = entry.result;
        let focus_id = (focus && active > 0).then_some(entry.id);
        if active > 0 {
            self.data.sessions.push(entry);
        }
        if focus && natural {
            self.data.completed_in_cycle += 1;
        }
        if next == Phase::Long {
            self.data.completed_in_cycle = 0;
        }
        self.select_phase(next);
        self.data.timer.after_focus = focus_id;
        self.data.timer.free_break = (free && active > 0).then(|| free_break(active));
        self.data.timer.last_result = Some(result);
    }
}
