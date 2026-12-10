import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planProgressSync } from '../sync/plan.mjs';

const fresh = { hash: null };
const empty = { revision: 0, hash: null };
const shared = { revision: 1, hash: 'a' };
const next = { revision: 2, hash: 'b' };
const changed = { hash: 'c' };

test('first synchronization keeps independent device records until a choice is made', () => {
  assert.equal(planProgressSync(changed, empty), 'upload');
  assert.equal(planProgressSync(fresh, shared), 'download');
  assert.equal(planProgressSync(changed, shared), 'conflict');
  assert.equal(planProgressSync({ hash: 'a' }, shared), 'unchanged');
  assert.equal(planProgressSync(fresh, empty), 'unchanged');
});

test('only one changed copy can be synchronized automatically', () => {
  assert.equal(planProgressSync({ hash: 'a' }, next, shared), 'download');
  assert.equal(planProgressSync(changed, shared, shared), 'upload');
  assert.equal(planProgressSync(changed, next, shared), 'conflict');
  assert.equal(planProgressSync({ hash: 'b' }, next, shared), 'unchanged');
  assert.equal(planProgressSync({ hash: 'a' }, empty, shared), 'conflict');
});
