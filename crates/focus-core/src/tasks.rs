use super::*;
use std::collections::HashSet;

pub(super) const MAX_TASKS: usize = 5000;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Task {
    pub id: u64,
    pub title: String,
    pub done: bool,
    pub archived: bool,
    #[serde(default)]
    pub details: TaskDetails,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TaskDetails {
    pub planned_for: Option<String>,
    pub project: Option<String>,
    pub tags: Vec<String>,
    pub estimate_minutes: Option<u16>,
}

impl TaskDetails {
    fn normalized(self) -> Result<Self, &'static str> {
        if self
            .planned_for
            .as_deref()
            .is_some_and(|date| !valid_day(date))
            || self
                .estimate_minutes
                .is_some_and(|value| !(1..=1440).contains(&value))
            || self.tags.len() > 8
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
        Ok(Self {
            project,
            tags,
            ..self
        })
    }

    pub(super) fn valid(&self) -> bool {
        self.clone()
            .normalized()
            .is_ok_and(|details| &details == self)
    }
}

impl Engine {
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
            task.title = title;
            task.details = details;
        } else {
            if self.data.tasks.len() >= MAX_TASKS {
                return Err("invalid");
            }
            let id = self.id();
            self.data.tasks.push(Task {
                id,
                title,
                done: false,
                archived: false,
                details,
            });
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

fn clean_text(value: &str, length: usize) -> Result<String, &'static str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > length || value.chars().any(char::is_control) {
        return Err("invalid");
    }
    Ok(value.into())
}

fn valid_day(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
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
        return false;
    };
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let last = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => 28 + u16::from(leap),
        _ => 0,
    };
    year > 0 && (1..=last).contains(&day)
}
