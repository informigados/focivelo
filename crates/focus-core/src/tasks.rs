use super::*;
use std::collections::HashSet;

pub(super) const MAX_TASKS: usize = 5000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Low,
    Normal,
    High,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskOrder {
    #[default]
    Created,
    Due,
    Priority,
    Title,
    Manual,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Repeat {
    Daily,
    Weekly,
    Weekdays,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Subtask {
    pub title: String,
    pub done: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Occurrence {
    pub series: u64,
    pub day: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Task {
    pub id: u64,
    pub title: String,
    pub done: bool,
    pub archived: bool,
    #[serde(default)]
    pub details: TaskDetails,
    #[serde(default)]
    pub occurrence: Option<Occurrence>,
    #[serde(default)]
    pub skipped: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TaskDetails {
    pub planned_for: Option<String>,
    pub project: Option<String>,
    pub tags: Vec<String>,
    pub estimate_minutes: Option<u16>,
    pub notes: Option<String>,
    pub priority: Option<Priority>,
    pub due_on: Option<String>,
    pub repeat: Option<Repeat>,
    pub repeat_days: u8,
    pub subtasks: Vec<Subtask>,
}

impl TaskDetails {
    fn normalized(self) -> Result<Self, &'static str> {
        if [self.planned_for.as_deref(), self.due_on.as_deref()]
            .into_iter()
            .flatten()
            .any(|date| !valid_day(date))
            || self
                .estimate_minutes
                .is_some_and(|value| !(1..=1440).contains(&value))
            || self.tags.len() > 8
            || self.subtasks.len() > 30
            || (self.repeat.is_some() && self.anchor().is_none())
            || (self.repeat == Some(Repeat::Weekdays) && !(1..=127).contains(&self.repeat_days))
            || (self.repeat != Some(Repeat::Weekdays) && self.repeat_days != 0)
        {
            return Err("invalid");
        }
        let project = self
            .project
            .as_deref()
            .map(|value| clean_text(value, 48))
            .transpose()?;
        let mut seen = HashSet::new();
        let mut tags = Vec::new();
        for source in self.tags {
            let value = clean_text(&source, 32)?;
            if value.contains(',') {
                return Err("invalid");
            }
            if seen.insert(value.to_lowercase()) {
                tags.push(value);
            }
        }
        let notes = self
            .notes
            .as_deref()
            .map(str::trim)
            .filter(|text| !text.is_empty());
        if notes.is_some_and(|text| {
            text.chars().count() > 2000
                || text
                    .chars()
                    .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        }) {
            return Err("invalid");
        }
        let subtasks = self
            .subtasks
            .iter()
            .map(|step| {
                Ok(Subtask {
                    title: task_title(&step.title)?,
                    done: step.done,
                })
            })
            .collect::<Result<_, &'static str>>()?;
        Ok(Self {
            project,
            tags,
            notes: notes.map(str::to_owned),
            subtasks,
            ..self
        })
    }

    fn anchor(&self) -> Option<&str> {
        self.planned_for.as_deref().or(self.due_on.as_deref())
    }

    pub(super) fn valid(&self) -> bool {
        self.clone()
            .normalized()
            .is_ok_and(|details| &details == self)
    }
}

impl Engine {
    pub(super) fn archive_tasks(
        &mut self,
        ids: &[u64],
        archived: bool,
    ) -> Result<(), &'static str> {
        let targets: HashSet<_> = ids.iter().copied().collect();
        if ids.is_empty() || ids.len() > MAX_TASKS || targets.len() != ids.len() {
            return Err("invalid");
        }
        let eligible = self
            .data
            .tasks
            .iter()
            .filter(|task| targets.contains(&task.id) && (archived || !task.skipped))
            .count();
        if eligible != ids.len() {
            return Err("invalid");
        }
        for task in &mut self.data.tasks {
            if targets.contains(&task.id) {
                task.archived = archived;
            }
        }
        if archived && self.data.selected.is_some_and(|id| targets.contains(&id)) {
            self.data.selected = None;
        }
        Ok(())
    }

    pub(super) fn move_task(
        &mut self,
        id: u64,
        anchor: u64,
        before: bool,
    ) -> Result<(), &'static str> {
        if id == anchor {
            return Err("invalid");
        }
        let rows = &mut self.data.tasks;
        let source = rows.iter().position(|row| row.id == id).ok_or("invalid")?;
        let target = rows
            .iter()
            .position(|row| row.id == anchor)
            .ok_or("invalid")?;
        if rows[source].archived != rows[target].archived {
            return Err("invalid");
        }
        let item = rows.remove(source);
        let target = target - usize::from(source < target);
        rows.insert(target + usize::from(!before), item);
        Ok(())
    }

    pub(super) fn save_task(
        &mut self,
        id: Option<u64>,
        title: &str,
        details: TaskDetails,
    ) -> Result<(), &'static str> {
        let title = task_title(title)?;
        let details = details.normalized()?;
        if let Some(id) = id {
            let task = self.task(id)?;
            if details.repeat.is_some() && task.occurrence.is_none() {
                task.occurrence = details.anchor().map(|day| Occurrence {
                    series: id,
                    day: day.into(),
                });
            }
            task.title = title;
            task.details = details;
        } else {
            if self.data.tasks.len() >= MAX_TASKS {
                return Err("invalid");
            }
            let id = self.id();
            let occurrence = details
                .repeat
                .and_then(|_| details.anchor())
                .map(|day| Occurrence {
                    series: id,
                    day: day.into(),
                });
            self.data.tasks.push(Task {
                id,
                title,
                done: false,
                archived: false,
                details,
                occurrence,
                skipped: false,
            });
        }
        Ok(())
    }

    pub(super) fn complete_occurrence(
        &mut self,
        id: u64,
        done: bool,
        skip: bool,
    ) -> Result<(), &'static str> {
        let task = self.task(id)?;
        if task.skipped || (skip && (task.done || task.archived || task.details.repeat.is_none())) {
            return Err("invalid");
        }
        let successor = if (done || skip) && !task.done {
            task.details
                .repeat
                .zip(task.occurrence.clone())
                .zip(task.details.anchor())
                .and_then(|((repeat, occurrence), anchor)| {
                    let days = match repeat {
                        Repeat::Daily => 1,
                        Repeat::Weekly => 7,
                        Repeat::Weekdays => {
                            let weekday = weekday_index(anchor)?;
                            (1..=7).find(|step| {
                                task.details.repeat_days & (1 << ((weekday + step) % 7)) != 0
                            })?
                        }
                    };
                    let day = shift_day(&occurrence.day, days)?;
                    let chosen = shift_day(anchor, days)?;
                    let mut next = task.clone();
                    next.done = false;
                    next.archived = false;
                    next.occurrence = Some(Occurrence {
                        series: occurrence.series,
                        day,
                    });
                    next.details.planned_for = task
                        .details
                        .planned_for
                        .as_deref()
                        .and_then(|date| shift_day(date, days));
                    next.details.due_on = task
                        .details
                        .due_on
                        .as_deref()
                        .and_then(|date| shift_day(date, days));
                    debug_assert_eq!(next.details.anchor(), Some(chosen.as_str()));
                    for step in &mut next.details.subtasks {
                        step.done = false;
                    }
                    Some(next)
                })
        } else {
            None
        };
        if let Some(mut next) = successor {
            let occurrence = next.occurrence.as_ref().expect("recurring successor");
            if !self.data.tasks.iter().any(|task| {
                task.occurrence.as_ref().is_some_and(|item| {
                    item.series == occurrence.series && item.day >= occurrence.day
                })
            }) {
                if self.data.tasks.len() >= MAX_TASKS {
                    return Err("invalid");
                }
                next.id = self.id();
                self.data.tasks.push(next);
            }
        }
        let task = self.task(id)?;
        task.done = done;
        if skip {
            task.archived = true;
            task.skipped = true;
        }
        if (done || skip) && self.data.selected == Some(id) {
            self.data.selected = None;
        }
        Ok(())
    }

    pub(super) fn task(&mut self, id: u64) -> Result<&mut Task, &'static str> {
        self.data
            .tasks
            .iter_mut()
            .find(|task| task.id == id)
            .ok_or("invalid")
    }

    pub(super) fn delete_task(&mut self, id: u64) -> Result<(), &'static str> {
        if !self.task(id)?.archived {
            return Err("invalid");
        }
        self.data.tasks.retain(|task| task.id != id);
        for session in self
            .data
            .sessions
            .iter_mut()
            .chain(self.data.timer.entry.iter_mut())
        {
            if session.task_id == Some(id) {
                session.task_id = None;
            }
        }
        Ok(())
    }
}

pub(super) fn task_title(title: &str) -> Result<String, &'static str> {
    clean_text(title, 160)
}

pub(super) fn clean_text(value: &str, length: usize) -> Result<String, &'static str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > length || value.chars().any(char::is_control) {
        return Err("invalid");
    }
    Ok(value.into())
}

pub(super) fn valid_day(value: &str) -> bool {
    day_parts(value).is_some()
}

fn month_days(year: u16, month: u16) -> u16 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            28 + u16::from(
                year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)),
            )
        }
        _ => 0,
    }
}

fn weekday_index(value: &str) -> Option<u16> {
    let (year, month, day) = day_parts(value)?;
    let years = u32::from(year - 1);
    let before_year = years * 365 + years / 4 - years / 100 + years / 400;
    let before_month: u32 = (1..month)
        .map(|month| u32::from(month_days(year, month)))
        .sum();
    Some(((before_year + before_month + u32::from(day - 1)) % 7) as u16)
}

fn shift_day(value: &str, days: u16) -> Option<String> {
    let (mut year, mut month, mut day) = day_parts(value)?;
    for _ in 0..days {
        day += 1;
        if day > month_days(year, month) {
            day = 1;
            month += 1;
            if month > 12 {
                month = 1;
                year += 1;
            }
        }
    }
    (year <= 9999).then(|| format!("{year:04}-{month:02}-{day:02}"))
}

fn day_parts(value: &str) -> Option<(u16, u16, u16)> {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let parse = |part: &[u8]| {
        part.iter().try_fold(0u16, |acc, byte| {
            byte.is_ascii_digit()
                .then(|| acc * 10 + u16::from(byte - b'0'))
        })
    };
    let (Some(year), Some(month), Some(day)) =
        (parse(&bytes[..4]), parse(&bytes[5..7]), parse(&bytes[8..]))
    else {
        return None;
    };
    (year > 0 && (1..=month_days(year, month)).contains(&day)).then_some((year, month, day))
}
