export type Method = 'adaptive' | 'classic' | 'light' | 'deep' | 'free' | 'custom';
export type Phase = 'focus' | 'short' | 'long';
export type Status = 'ready' | 'running' | 'paused';
export type Theme = 'system' | 'light' | 'dark';
export type Contrast = 'system' | 'standard' | 'high';
export type TextScale = 'normal' | 'large' | 'extra_large';
export type Backdrop = 'plain' | 'soft' | 'custom';
export type CounterEffect = 'sweep' | 'steps' | 'fade' | 'still';
export type Appearance = { contrast: Contrast; text_scale: TextScale; backdrop: Backdrop; timer_shortcut: boolean; counter_effect: CounterEffect };
export type WidgetLayout = 'horizontal' | 'circular' | 'bar';
export type WidgetSize = 'small' | 'standard' | 'large';
export type WidgetPosition = 'automatic' | 'centered' | 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
export type WidgetSurface = 'solid' | 'translucent' | 'floating';
export type WidgetPreferences = { layout: WidgetLayout; size: WidgetSize; position: WidgetPosition; pinned: boolean; surface: WidgetSurface };
export type Locale = 'pt-BR' | 'pt-PT' | 'en' | 'es';
export type Context = 'work' | 'study' | 'reading';
export type Plan = { focus: number; short: number; long: number; cycles: number };
export type Priority = 'low' | 'normal' | 'high';
export type TaskOrder = 'created' | 'due' | 'priority' | 'title' | 'manual';
export type Repeat = 'daily' | 'weekly' | 'weekdays';
export type Subtask = { title: string; done: boolean };
export type TaskDetails = {
  planned_for: string | null; project: string | null; tags: string[]; estimate_minutes: number | null;
  notes: string | null; priority: Priority | null; due_on: string | null; repeat: Repeat | null; repeat_days: number; subtasks: Subtask[];
};
export type Task = { id: number; title: string; done: boolean; archived: boolean; details: TaskDetails; skipped: boolean };
export type DailyGoal = { unit: 'minutes' | 'sessions'; target: number };
export type ProposedTaskChange =
  | { operation: 'create'; title: string }
  | { operation: 'rename'; id: number; expected_title: string; title: string }
  | { operation: 'complete'; id: number; expected_title: string };
export type WeeklyGoals = { focus_days: number | null; breaks: number | null };
export type RhythmStatus =
  | { type: 'disabled' | 'steady' | 'cooldown' | 'proposal' }
  | { type: 'learning'; samples: number; days: number };
export type Session = {
  id: number; phase: Phase; context: Context; method: Method; task_id: number | null;
  planned: number | null; active: number; started_utc: number; ended_utc: number;
  result: 'completed' | 'interrupted'; uncertain: boolean;
  feedback: { focus: number; fatigue: number } | null; after_focus: number | null;
  manual: boolean; attribution: { task: string; project: string | null } | null;
};
export type Suggestion = {
  id: number; previous: Plan; proposal: Plan; samples: number; days: number;
  focus: number; fatigue: number; interrupted: number; completed: number; breaks: number;
  expected_breaks: number; created: number; accepted: boolean | null;
};
export type Snapshot = {
  elapsed: number; planned: number | null; next_phase: Phase; next_minutes: number | null;
  plan: Plan; adaptive_plan: Plan; suggestion: Suggestion | null; rhythm_status: RhythmStatus;
  data: {
    revision: number; method: Method; context: Context; selected: number | null;
    completed_in_cycle: number; tasks: Task[]; sessions?: Session[];
    timer: { phase: Phase; status: Status; entry: Session | null; recovered: boolean; last_result: Session['result'] | null };
    rhythms: { context: Context; plan: Plan; reset_at: number; log: Suggestion[]; goals: WeeklyGoals }[];
    preferences: {
      locale: Locale; theme: Theme; notifications: boolean; minimize: boolean;
      reduce_motion: boolean; adaptation: boolean; custom: Plan;
      appearance: Appearance; widget: WidgetPreferences;
      daily_goal: DailyGoal | null;
      task_order: TaskOrder;
    };
  };
};

type PreferenceAction = 'set_notifications' | 'set_minimize' | 'set_adaptation';
export type Action =
  | { type: 'apply_task_proposal'; revision: number; change: ProposedTaskChange }
  | { type: 'start' | 'pause' | 'finish' | 'reset' | 'save_suggestion' | 'undo_rhythm' | 'reset_rhythm' }
  | { type: 'select_phase'; phase: Phase } | { type: 'select_method'; method: Method }
  | { type: 'select_context'; context: Context } | { type: 'set_custom'; plan: Plan }
  | { type: 'add_task'; title: string } | { type: 'rename_task'; id: number; title: string }
  | { type: 'save_task'; id: number | null; title: string; details: TaskDetails }
  | { type: 'complete_task'; id: number; done: boolean }
  | { type: 'skip_occurrence'; id: number }
  | { type: 'log_focus'; minutes: number; ended_utc: number; task_id: number | null }
  | { type: 'edit_manual_focus'; id: number; minutes: number; ended_utc: number; task_id: number | null }
  | { type: 'delete_manual_focus'; id: number }
  | { type: 'set_daily_goal'; goal: DailyGoal | null }
  | { type: 'set_task_order'; order: TaskOrder }
  | { type: 'move_task'; id: number; anchor: number; before: boolean }
  | { type: 'archive_task'; id: number; archived: boolean } | { type: 'delete_task'; id: number }
  | { type: 'archive_tasks'; ids: number[]; archived: boolean }
  | { type: 'select_task'; id: number | null }
  | { type: 'set_locale'; locale: Locale } | { type: 'set_theme'; theme: Theme }
  | { type: 'set_contrast'; contrast: Contrast } | { type: 'set_text_scale'; scale: TextScale }
  | { type: 'set_backdrop'; backdrop: Backdrop } | { type: 'set_timer_shortcut'; enabled: boolean }
  | { type: 'set_counter_effect'; effect: CounterEffect } | { type: 'set_widget_surface'; surface: WidgetSurface }
  | { type: 'reset_appearance' }
  | { type: 'set_widget_layout'; layout: WidgetLayout } | { type: 'set_widget_size'; size: WidgetSize }
  | { type: 'set_widget_position'; position: WidgetPosition } | { type: 'pin_widget'; pinned: boolean }
  | { type: PreferenceAction; enabled: boolean } | { type: 'set_motion'; reduced: boolean }
  | { type: 'rate'; id: number; focus: number; fatigue: number }
  | { type: 'set_weekly_goals'; context: Context; goals: WeeklyGoals }
  | { type: 'decide'; id: number; accept: boolean };
export type Dispatch = (action: Action) => Promise<boolean>;
export type ShellMode = 'desktop' | 'widget' | 'web';
export type ProjectLink = 'informigados' | 'alex-brito' | 'repository' | 'studio' | 'releases';
export type UpdateAvailability = { status: 'manual' } | { status: 'current' }
  | { status: 'available'; version: string; automatic: boolean };
export type ShellCommand = 'open_widget' | 'close_widget' | 'export_data' | 'enter_fullscreen' | 'leave_fullscreen';
export type AppPort = {
  current: { view: Snapshot; at: number } | null;
  send: Dispatch;
  error: string;
  refresh: () => Promise<void>;
  command: (name: ShellCommand) => Promise<string | boolean | undefined>;
  widgetClosed?: number;
  loginStartup?: (enabled?: boolean) => Promise<boolean | null>;
  openProjectLink?: (destination: ProjectLink) => Promise<void>;
  updates?: { check: () => Promise<UpdateAvailability>; install: (version: string) => Promise<void> };
  restore: (input: string, revision: number) => Promise<boolean>;
};
