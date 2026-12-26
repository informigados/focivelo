use super::*;

const DAY: i64 = 86_400_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Suggestion {
    pub id: u64,
    pub created: i64,
    pub previous: Plan,
    pub proposal: Plan,
    pub samples: usize,
    pub days: usize,
    pub focus: f32,
    pub fatigue: f32,
    pub interrupted: usize,
    pub completed: usize,
    pub breaks: usize,
    pub expected_breaks: usize,
    pub version: u8,
    pub accepted: Option<bool>,
    pub decided: Option<i64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Rhythm {
    pub context: Context,
    pub plan: Plan,
    pub reset_at: i64,
    pub log: Vec<Suggestion>,
    #[serde(default)]
    pub goals: WeeklyGoals,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct WeeklyGoals {
    pub focus_days: Option<u8>,
    pub breaks: Option<u8>,
}

impl WeeklyGoals {
    pub(super) fn valid(self) -> bool {
        self.focus_days.is_none_or(|value| (1..=7).contains(&value))
            && self.breaks.is_none_or(|value| (1..=35).contains(&value))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RhythmStatus {
    Disabled,
    Learning { samples: usize, days: usize },
    Steady,
    Cooldown,
    Proposal,
}

impl Engine {
    pub(super) fn rhythm(&self) -> Option<&Rhythm> {
        self.data
            .rhythms
            .iter()
            .find(|r| r.context == self.data.context)
    }

    fn rhythm_mut(&mut self, context: Context) -> &mut Rhythm {
        if let Some(index) = self.data.rhythms.iter().position(|r| r.context == context) {
            return &mut self.data.rhythms[index];
        }
        self.data.rhythms.push(Rhythm {
            context,
            plan: Plan::default(),
            reset_at: 0,
            log: Vec::new(),
            goals: WeeklyGoals::default(),
        });
        self.data.rhythms.last_mut().expect("rhythm just inserted")
    }

    pub fn suggestion(&self, now: i64) -> Option<Suggestion> {
        self.assess_rhythm(now).1
    }

    pub fn assess_rhythm(&self, now: i64) -> (RhythmStatus, Option<Suggestion>) {
        if !self.data.preferences.adaptation {
            return (RhythmStatus::Disabled, None);
        }
        let rhythm = self.rhythm();
        if let Some(last) = rhythm.and_then(|r| r.log.last()) {
            if last.accepted.is_none() {
                return (RhythmStatus::Proposal, Some(last.clone()));
            }
            if now.saturating_sub(last.created) < 3 * DAY {
                return (RhythmStatus::Cooldown, None);
            }
        }
        let minimum = now
            .saturating_sub(14 * DAY)
            .max(rhythm.map_or(i64::MIN, |r| r.reset_at));
        let mut rows: Vec<_> = self
            .data
            .sessions
            .iter()
            .filter(|s| {
                s.ended_utc >= minimum
                    && s.ended_utc <= now
                    && s.context == self.data.context
                    && s.phase == Phase::Focus
                    && !s.manual
                    && s.planned.is_some()
                    && !s.uncertain
                    && s.feedback.is_some()
            })
            .collect();
        rows.sort_unstable_by_key(|s| (std::cmp::Reverse(s.ended_utc), std::cmp::Reverse(s.id)));
        rows.truncate(8);
        let days = rows
            .iter()
            .map(|s| s.ended_utc.div_euclid(DAY))
            .collect::<std::collections::BTreeSet<_>>()
            .len();
        let samples = rows.len();
        if samples < 5 || days < 3 {
            return (RhythmStatus::Learning { samples, days }, None);
        }
        let focus = median(
            rows.iter()
                .filter_map(|s| s.feedback.map(|f| f.focus))
                .collect(),
        );
        let fatigue = median(
            rows.iter()
                .filter_map(|s| s.feedback.map(|f| f.fatigue))
                .collect(),
        );
        let completed = rows
            .iter()
            .filter(|s| s.result == ResultKind::Completed)
            .count();
        let interrupted = samples - completed;
        let breaks = rows
            .iter()
            .filter(|s| {
                self.data.sessions.iter().any(|b| {
                    b.after_focus == Some(s.id)
                        && b.phase != Phase::Focus
                        && !b.uncertain
                        && b.result == ResultKind::Completed
                })
            })
            .count();
        let previous = rhythm.map_or_else(Plan::default, |r| r.plan);
        let mut proposal = previous;
        if fatigue >= 4.0 || interrupted * 5 >= samples * 2 {
            proposal.focus = previous.focus.saturating_sub(4).max(10);
            proposal.short = (previous.short + 2).min(20);
        } else if focus >= 4.0
            && fatigue <= 2.0
            && completed * 5 >= samples * 4
            && breaks * 5 >= samples * 4
        {
            proposal.focus = (previous.focus + 3).min(60);
        }
        if proposal == previous {
            return (RhythmStatus::Steady, None);
        }
        (
            RhythmStatus::Proposal,
            Some(Suggestion {
                id: 0,
                created: now,
                previous,
                proposal,
                samples,
                days,
                focus,
                fatigue,
                interrupted,
                completed,
                breaks,
                expected_breaks: samples,
                version: 1,
                accepted: None,
                decided: None,
            }),
        )
    }

    pub(super) fn set_weekly_goals(
        &mut self,
        context: Context,
        goals: WeeklyGoals,
    ) -> Result<(), &'static str> {
        if !goals.valid() {
            return Err("invalid");
        }
        self.rhythm_mut(context).goals = goals;
        Ok(())
    }

    pub(super) fn save_suggestion(&mut self, now: i64) -> Result<(), &'static str> {
        let mut suggestion = self.suggestion(now).ok_or("invalid")?;
        if suggestion.id == 0 {
            suggestion.id = self.id();
            self.rhythm_mut(self.data.context).log.push(suggestion);
        }
        Ok(())
    }

    pub(super) fn decide(&mut self, id: u64, accept: bool, now: i64) -> Result<(), &'static str> {
        if !self.data.preferences.adaptation {
            return Err("invalid");
        }
        if accept {
            self.require_idle()?;
        }
        let rhythm = self.rhythm_mut(self.data.context);
        let suggestion = rhythm
            .log
            .last_mut()
            .filter(|r| r.id == id && r.accepted.is_none())
            .ok_or("invalid")?;
        suggestion.accepted = Some(accept);
        suggestion.decided = Some(now);
        if accept {
            rhythm.plan = suggestion.proposal;
            if self.data.method == Method::Adaptive {
                self.data.completed_in_cycle = 0;
            }
        }
        Ok(())
    }

    pub(super) fn undo_rhythm(&mut self, now: i64) -> Result<(), &'static str> {
        self.require_idle()?;
        let rhythm = self.rhythm_mut(self.data.context);
        let last = rhythm
            .log
            .iter()
            .rev()
            .find(|r| r.accepted == Some(true) && r.created >= rhythm.reset_at)
            .filter(|r| r.proposal == rhythm.plan)
            .ok_or("invalid")?;
        rhythm.plan = last.previous;
        close_pending(rhythm, now);
        rhythm.reset_at = now;
        self.data.completed_in_cycle = 0;
        Ok(())
    }

    pub(super) fn reset_rhythm(&mut self, now: i64) -> Result<(), &'static str> {
        self.require_idle()?;
        let rhythm = self.rhythm_mut(self.data.context);
        close_pending(rhythm, now);
        rhythm.plan = Plan::default();
        rhythm.reset_at = now;
        self.data.completed_in_cycle = 0;
        Ok(())
    }
}

fn close_pending(rhythm: &mut Rhythm, now: i64) {
    if let Some(last) = rhythm.log.last_mut().filter(|r| r.accepted.is_none()) {
        last.accepted = Some(false);
        last.decided = Some(now);
    }
}

fn median(mut values: Vec<u8>) -> f32 {
    values.sort_unstable();
    (f32::from(values[(values.len() - 1) / 2]) + f32::from(values[values.len() / 2])) / 2.0
}
