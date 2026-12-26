mod backup;
mod presentation;
mod rhythm;
mod tasks;
mod timer;

pub use presentation::*;
pub use rhythm::*;
use serde::{Deserialize, Serialize};
use tasks::task_title;
pub use tasks::*;
pub use timer::*;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Method {
    #[default]
    Adaptive,
    Classic,
    Light,
    Deep,
    Free,
    Custom,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Context {
    #[default]
    Work,
    Study,
    Reading,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Locale {
    #[default]
    #[serde(rename = "pt-BR")]
    Pt,
    #[serde(rename = "pt-PT")]
    PtPt,
    #[serde(rename = "en")]
    En,
    #[serde(rename = "es")]
    Es,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Plan {
    pub focus: u8,
    pub short: u8,
    pub long: u8,
    pub cycles: u8,
}

impl Default for Plan {
    fn default() -> Self {
        Self {
            focus: 25,
            short: 5,
            long: 15,
            cycles: 4,
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub locale: Locale,
    pub theme: Theme,
    pub notifications: bool,
    pub minimize: bool,
    pub reduce_motion: bool,
    pub adaptation: bool,
    pub custom: Plan,
    pub appearance: Appearance,
    pub widget: WidgetPreferences,
    pub daily_goal: Option<DailyGoal>,
    pub task_order: TaskOrder,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "unit", content = "target", rename_all = "snake_case")]
pub enum DailyGoal {
    Minutes(u16),
    Sessions(u16),
}

impl DailyGoal {
    fn valid(self) -> bool {
        match self {
            Self::Minutes(value) => (1..=1440).contains(&value),
            Self::Sessions(value) => (1..=48).contains(&value),
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Data {
    pub revision: u64,
    pub serial: u64,
    pub method: Method,
    pub context: Context,
    pub preferences: Preferences,
    pub tasks: Vec<Task>,
    pub selected: Option<u64>,
    pub timer: Timer,
    pub completed_in_cycle: u8,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sessions: Vec<Session>,
    pub rhythms: Vec<Rhythm>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Snapshot {
    pub data: Data,
    pub elapsed: u64,
    pub planned: Option<u64>,
    pub next_phase: Phase,
    pub next_minutes: Option<u64>,
    pub plan: Plan,
    pub adaptive_plan: Plan,
    pub suggestion: Option<Suggestion>,
    pub rhythm_status: RhythmStatus,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case")]
pub enum ProposedTaskChange {
    Create {
        title: String,
    },
    Rename {
        id: u64,
        expected_title: String,
        title: String,
    },
    Complete {
        id: u64,
        expected_title: String,
    },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    ApplyTaskProposal {
        revision: u64,
        change: ProposedTaskChange,
    },
    Start,
    Pause,
    Finish,
    Reset,
    SelectPhase {
        phase: Phase,
    },
    SelectMethod {
        method: Method,
    },
    SelectContext {
        context: Context,
    },
    SetCustom {
        plan: Plan,
    },
    AddTask {
        title: String,
    },
    RenameTask {
        id: u64,
        title: String,
    },
    SaveTask {
        id: Option<u64>,
        title: String,
        details: TaskDetails,
    },
    CompleteTask {
        id: u64,
        done: bool,
    },
    SkipOccurrence {
        id: u64,
    },
    LogFocus {
        minutes: u16,
        ended_utc: i64,
        task_id: Option<u64>,
    },
    EditManualFocus {
        id: u64,
        minutes: u16,
        ended_utc: i64,
        task_id: Option<u64>,
    },
    DeleteManualFocus {
        id: u64,
    },
    SetDailyGoal {
        goal: Option<DailyGoal>,
    },
    SetTaskOrder {
        order: TaskOrder,
    },
    MoveTask {
        id: u64,
        anchor: u64,
        before: bool,
    },
    ArchiveTask {
        id: u64,
        archived: bool,
    },
    DeleteTask {
        id: u64,
    },
    SelectTask {
        id: Option<u64>,
    },
    SetTheme {
        theme: Theme,
    },
    SetLocale {
        locale: Locale,
    },
    SetNotifications {
        enabled: bool,
    },
    SetMinimize {
        enabled: bool,
    },
    SetMotion {
        reduced: bool,
    },
    SetContrast {
        contrast: Contrast,
    },
    SetTextScale {
        scale: TextScale,
    },
    SetBackdrop {
        backdrop: Backdrop,
    },
    SetTimerShortcut {
        enabled: bool,
    },
    ResetAppearance,
    SetWidgetLayout {
        layout: WidgetLayout,
    },
    SetCounterEffect {
        effect: CounterEffect,
    },
    SetWidgetSurface {
        surface: WidgetSurface,
    },
    SetWidgetSize {
        size: WidgetSize,
    },
    SetWidgetPosition {
        position: WidgetPosition,
    },
    PinWidget {
        pinned: bool,
    },
    SetAdaptation {
        enabled: bool,
    },
    SetWeeklyGoals {
        context: Context,
        goals: WeeklyGoals,
    },
    Rate {
        id: u64,
        focus: u8,
        fatigue: u8,
    },
    SaveSuggestion,
    Decide {
        id: u64,
        accept: bool,
    },
    UndoRhythm,
    ResetRhythm,
}

#[derive(Clone, Default)]
pub struct Engine {
    pub data: Data,
    running: Option<Running>,
}

#[derive(Clone, Copy)]
pub struct Clock {
    pub mono: u64,
    pub utc: i64,
}

impl Engine {
    pub fn restore(mut data: Data) -> Self {
        data.backfill_attribution();
        if data.timer.status == Status::Running {
            data.timer.status = Status::Paused;
            data.timer.recovered = true;
            if let Some(entry) = &mut data.timer.entry {
                entry.uncertain = true;
            }
            data.revision += 1;
        }
        Self {
            data,
            running: None,
        }
    }

    pub fn snapshot(&self, clock: Clock) -> Snapshot {
        let plan = self.plan();
        let next_phase = self.next_phase();
        let (rhythm_status, suggestion) = self.assess_rhythm(clock.utc);
        Snapshot {
            data: self.data.clone(),
            elapsed: self.elapsed(clock),
            planned: self.planned(self.data.timer.phase),
            next_phase,
            next_minutes: if self.data.method == Method::Free
                && self.data.timer.phase == Phase::Focus
            {
                Some(free_break(self.elapsed(clock)))
            } else {
                self.planned(next_phase).map(|ms| ms / MINUTE)
            },
            plan,
            adaptive_plan: self.adaptive_plan(),
            suggestion,
            rhythm_status,
        }
    }

    pub fn plan(&self) -> Plan {
        let base = Plan::default();
        match self.data.method {
            Method::Adaptive => self.adaptive_plan(),
            Method::Classic | Method::Free => base,
            Method::Light => Plan {
                focus: 12,
                short: 3,
                ..base
            },
            Method::Deep => Plan {
                focus: 50,
                short: 10,
                ..base
            },
            Method::Custom => self.data.preferences.custom,
        }
    }

    fn adaptive_plan(&self) -> Plan {
        self.rhythm().map(|rhythm| rhythm.plan).unwrap_or_default()
    }

    pub fn apply(&mut self, action: Action, now: Clock) -> Result<(), &'static str> {
        match action {
            Action::ApplyTaskProposal { revision, change } => {
                if revision != self.data.revision {
                    return Err("invalid");
                }
                let (id, expected_title, action) = match change {
                    ProposedTaskChange::Create { title } => {
                        return self.apply(Action::AddTask { title }, now);
                    }
                    ProposedTaskChange::Rename {
                        id,
                        expected_title,
                        title,
                    } => (id, expected_title, Action::RenameTask { id, title }),
                    ProposedTaskChange::Complete { id, expected_title } => {
                        (id, expected_title, Action::CompleteTask { id, done: true })
                    }
                };
                if !self.data.tasks.iter().any(|task| {
                    task.id == id && !task.archived && !task.done && task.title == expected_title
                }) {
                    return Err("invalid");
                }
                return self.apply(action, now);
            }
            Action::Start => self.start(now)?,
            Action::Pause => self.pause(now, false),
            Action::Finish => {
                if self.data.timer.entry.is_none() {
                    return Err("invalid");
                }
                self.finish(now, false);
            }
            Action::Reset => self.reset_stage(),
            Action::SelectPhase { phase } => {
                self.require_idle()?;
                if self.data.timer.phase != phase {
                    self.select_phase(phase);
                }
            }
            Action::SelectMethod { method } => {
                self.require_idle()?;
                self.data.method = method;
                self.data.completed_in_cycle = 0;
                self.select_phase(Phase::Focus);
            }
            Action::SelectContext { context } => {
                self.require_idle()?;
                self.data.context = context;
                self.data.completed_in_cycle = 0;
                self.select_phase(Phase::Focus);
            }
            Action::SetCustom { plan } => {
                self.require_idle()?;
                if !plan.valid_custom() {
                    return Err("invalid");
                }
                self.data.preferences.custom = plan;
                self.data.method = Method::Custom;
                self.data.completed_in_cycle = 0;
                self.select_phase(Phase::Focus);
            }
            Action::AddTask { title } => {
                self.save_task(None, &title, TaskDetails::default())?;
            }
            Action::RenameTask { id, title } => self.task(id)?.title = task_title(&title)?,
            Action::SaveTask { id, title, details } => self.save_task(id, &title, details)?,
            Action::CompleteTask { id, done } => self.complete_occurrence(id, done, false)?,
            Action::SkipOccurrence { id } => self.complete_occurrence(id, false, true)?,
            Action::LogFocus {
                minutes,
                ended_utc,
                task_id,
            } => self.save_manual_focus(None, minutes, ended_utc, task_id, now)?,
            Action::EditManualFocus {
                id,
                minutes,
                ended_utc,
                task_id,
            } => {
                self.save_manual_focus(Some(id), minutes, ended_utc, task_id, now)?;
            }
            Action::DeleteManualFocus { id } => {
                let index = self.manual_session_index(id)?;
                self.data.sessions.remove(index);
            }
            Action::SetDailyGoal { goal } => {
                if goal.is_some_and(|goal| !goal.valid()) {
                    return Err("invalid");
                }
                self.data.preferences.daily_goal = goal;
            }
            Action::SetTaskOrder { order } => self.data.preferences.task_order = order,
            Action::MoveTask { id, anchor, before } => self.move_task(id, anchor, before)?,
            Action::ArchiveTask { id, archived } => {
                let task = self.task(id)?;
                if task.skipped && !archived {
                    return Err("invalid");
                }
                task.archived = archived;
                if archived && self.data.selected == Some(id) {
                    self.data.selected = None;
                }
            }
            Action::DeleteTask { id } => self.delete_task(id)?,
            Action::SelectTask { id } => {
                if let Some(id) = id {
                    let task = self.task(id)?;
                    if task.done || task.archived {
                        return Err("invalid");
                    }
                }
                self.data.selected = id;
            }
            Action::SetTheme { theme } => self.data.preferences.theme = theme,
            Action::SetLocale { locale } => self.data.preferences.locale = locale,
            Action::SetNotifications { enabled } => self.data.preferences.notifications = enabled,
            Action::SetMinimize { enabled } => self.data.preferences.minimize = enabled,
            Action::SetMotion { reduced } => self.data.preferences.reduce_motion = reduced,
            Action::SetContrast { contrast } => {
                self.data.preferences.appearance.contrast = contrast
            }
            Action::SetTextScale { scale } => self.data.preferences.appearance.text_scale = scale,
            Action::SetBackdrop { backdrop } => {
                self.data.preferences.appearance.backdrop = backdrop
            }
            Action::SetTimerShortcut { enabled } => {
                self.data.preferences.appearance.timer_shortcut = enabled
            }
            Action::ResetAppearance => {
                let preferences = &mut self.data.preferences;
                preferences.appearance = Appearance::default();
                preferences.theme = Theme::System;
                preferences.reduce_motion = false;
            }
            Action::SetWidgetLayout { layout } => self.data.preferences.widget.layout = layout,
            Action::SetCounterEffect { effect } => {
                self.data.preferences.appearance.counter_effect = effect
            }
            Action::SetWidgetSurface { surface } => self.data.preferences.widget.surface = surface,
            Action::SetWidgetSize { size } => self.data.preferences.widget.size = size,
            Action::SetWidgetPosition { position } => {
                self.data.preferences.widget.position = position
            }
            Action::PinWidget { pinned } => self.data.preferences.widget.pinned = pinned,
            Action::SetAdaptation { enabled } => self.data.preferences.adaptation = enabled,
            Action::SetWeeklyGoals { context, goals } => self.set_weekly_goals(context, goals)?,
            Action::Rate { id, focus, fatigue } => {
                if !(1..=5).contains(&focus) || !(1..=5).contains(&fatigue) {
                    return Err("invalid");
                }
                let entry = self
                    .data
                    .sessions
                    .iter_mut()
                    .find(|s| s.id == id && s.phase == Phase::Focus && !s.manual)
                    .ok_or("invalid")?;
                entry.feedback = Some(Feedback { focus, fatigue });
            }
            Action::SaveSuggestion => self.save_suggestion(now.utc)?,
            Action::Decide { id, accept } => self.decide(id, accept, now.utc)?,
            Action::UndoRhythm => self.undo_rhythm(now.utc)?,
            Action::ResetRhythm => self.reset_rhythm(now.utc)?,
        }
        self.data.revision += 1;
        Ok(())
    }

    fn require_idle(&self) -> Result<(), &'static str> {
        if self.data.timer.status == Status::Ready {
            Ok(())
        } else {
            Err("busy")
        }
    }

    fn id(&mut self) -> u64 {
        self.data.serial += 1;
        self.data.serial
    }
}
pub use backup::*;
