import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRemaining, sprintBlocksStudy, sprintRemaining, startSprint, toggleSprint } from '../src/sprint.js';

test('pausing preserves the remaining time and resume resets the deadline', () => {
  const started = startSprint(1, 100);
  const paused = toggleSprint(started, 30_100);
  assert.equal(sprintRemaining(paused, 600_100), 30_000);
  assert.equal(formatRemaining(sprintRemaining(paused, 600_100)), '0:30');
  assert.ok(sprintBlocksStudy(paused, 600_100));
  const resumed = toggleSprint(paused, 600_100);
  assert.equal(sprintRemaining(resumed, 610_100), 20_000);
  assert.ok(!sprintBlocksStudy(resumed, 610_100));
  assert.ok(sprintBlocksStudy(resumed, 630_100));
  assert.equal(startSprint(0, 100), undefined);
  assert.equal(sprintRemaining(startSprint(1440, 100), 100), 86_400_000);
  assert.equal(startSprint(1441, 100), undefined);
});
