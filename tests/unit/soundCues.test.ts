import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextCue, type CueSample } from '../../packages/ui/soundCues.ts';

const ready: CueSample = { at: 0, visible: true, status: 'ready', phase: 'focus', elapsed: 0, planned: 240_000 };
const running: CueSample = { ...ready, at: 20_000, status: 'running', id: 9, started: 20_000 };

test('plays a fresh start only, with separate focus and break cues', () => {
  assert.equal(nextCue(undefined, running), undefined);
  assert.equal(nextCue(ready, running), 'focusStart');
  assert.equal(nextCue(ready, { ...running, phase: 'short' }), 'restStart');
  assert.equal(nextCue(ready, { ...running, started: 0 }), undefined);
  assert.equal(nextCue({ ...running, status: 'paused' }, running), undefined);
});

test('plays one fresh end for the observed session', () => {
  const finished: CueSample = {
    ...ready, phase: 'short', at: 260_000, ended: { id: 9, at: 260_000, uncertain: false },
  };
  assert.equal(nextCue(running, finished), 'focusEnd');
  assert.equal(nextCue({ ...running, phase: 'short' }, finished), 'restEnd');
  assert.equal(nextCue(finished, finished), undefined);
  assert.equal(nextCue(running, { ...finished, ended: { id: 7, at: 260_000, uncertain: false } }), undefined);
  assert.equal(nextCue(running, { ...finished, ended: { id: 9, at: 260_000, uncertain: true } }), undefined);
  assert.equal(nextCue(running, { ...finished, at: 290_000 }), undefined);
});

test('plays milestones at 25, 50 and 75 percent without replay after a pause or gap', () => {
  for (const elapsed of [60_000, 120_000, 180_000]) {
    const before = { ...running, at: 20_000 + elapsed - 1000, elapsed: elapsed - 1000 };
    const atMilestone = { ...before, at: before.at + 1000, elapsed };
    assert.equal(nextCue(before, atMilestone), 'progress');
    assert.equal(nextCue(atMilestone, atMilestone), undefined);
    assert.equal(nextCue({ ...before, status: 'paused' }, atMilestone), undefined);
    assert.equal(nextCue(before, { ...atMilestone, at: before.at + 20_000 }), undefined);
    assert.equal(nextCue(before, { ...atMilestone, visible: false }), undefined);
    assert.equal(nextCue({ ...before, visible: false }, atMilestone), undefined);
  }
  assert.equal(nextCue(running, { ...running, at: 21_000, elapsed: 60_000 }), undefined);
  assert.equal(nextCue(running, { ...running, planned: null, elapsed: 60_000 }), undefined);
});

test('can play progress only halfway through', () => {
  for (const elapsed of [60_000, 120_000, 180_000]) {
    const before = { ...running, at: 20_000 + elapsed - 1000, elapsed: elapsed - 1000 };
    assert.equal(nextCue(before, { ...before, at: before.at + 1000, elapsed }, 2),
      elapsed === 120_000 ? 'progress' : undefined);
  }
});
