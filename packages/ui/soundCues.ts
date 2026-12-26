import type { Phase, Status } from '../contracts';

export type Cue = 'focusStart' | 'restStart' | 'progress' | 'focusEnd' | 'restEnd';

export type CueSample = {
  at: number;
  visible: boolean;
  status: Status;
  phase: Phase;
  id?: number;
  started?: number;
  ended?: { id: number; at: number; uncertain: boolean };
  elapsed: number;
  planned: number | null;
};

export function nextCue(before: CueSample | undefined, now: CueSample, progressSteps: 2 | 4 = 4): Cue | undefined {
  if (!before?.visible || !now.visible || now.at < before.at) return;
  if (before.status === 'ready' && now.status === 'running' && now.id !== undefined &&
      now.started !== undefined && Math.abs(now.at - now.started) <= 4500) {
    return now.phase === 'focus' ? 'focusStart' : 'restStart';
  }
  if (before.status !== 'ready' && now.status === 'ready' && now.ended &&
      now.ended.id === before.id && !now.ended.uncertain && Math.abs(now.at - now.ended.at) <= 4500) {
    return before.phase === 'focus' ? 'focusEnd' : 'restEnd';
  }
  if (now.at - before.at > 4500 || before.status !== 'running' || now.status !== 'running' || now.id !== before.id ||
      now.planned === null || now.planned < 240_000) return;
  if (now.planned !== before.planned || now.elapsed - before.elapsed > 4500) return;
  const milestone = Math.floor(now.elapsed * progressSteps / now.planned);
  if (milestone > Math.floor(before.elapsed * progressSteps / now.planned) && milestone < progressSteps) return 'progress';
}
