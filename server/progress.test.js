import test from 'node:test';
import assert from 'node:assert/strict';
import { locate, frontier, allowedDecisions, parseProcess } from './progress.js';

test('a new student waits for group discussion', () => {
  const position = locate([]);
  assert.deepEqual(position, { waitingAt: 'GD', outcome: 'IN_PROCESS' });
  assert.equal(frontier(position), 'GD');
});

test('clearing a round opens the next one', () => {
  const position = locate([
    { stage: 'GD', decision: 'CLEARED' },
    { stage: 'L1', decision: 'CLEARED' },
  ]);
  assert.deepEqual(position, { waitingAt: 'L2', outcome: 'IN_PROCESS' });
});

test('a hold stays on that round', () => {
  const position = locate([{ stage: 'GD', decision: 'ON_HOLD' }]);
  assert.deepEqual(position, { waitingAt: 'GD', outcome: 'ON_HOLD' });
});

test('not cleared stops the process on that round', () => {
  const position = locate([
    { stage: 'GD', decision: 'CLEARED' },
    { stage: 'L1', decision: 'NOT_CLEARED' },
  ]);
  assert.deepEqual(position, { waitingAt: 'L1', outcome: 'REJECTED' });
  assert.equal(frontier(position), 'L1');
});

test('HR selection finishes the drive', () => {
  const position = locate([
    { stage: 'GD', decision: 'CLEARED' },
    { stage: 'L1', decision: 'CLEARED' },
    { stage: 'L2', decision: 'CLEARED' },
    { stage: 'MANAGERIAL', decision: 'CLEARED' },
    { stage: 'HR', decision: 'SELECTED' },
  ]);
  assert.deepEqual(position, { waitingAt: null, outcome: 'SELECTED' });
  assert.equal(frontier(position), 'HR');
});

test('HR uses selection, earlier rounds use cleared', () => {
  assert.deepEqual(allowedDecisions('L2'), ['CLEARED', 'NOT_CLEARED', 'ON_HOLD']);
  assert.deepEqual(allowedDecisions('HR'), ['SELECTED', 'NOT_CLEARED', 'ON_HOLD']);
});

test('process steps stay in the order the company chose', () => {
  assert.deepEqual(parseProcess(['hr', 'GD', 'written', 'GD']), ['HR', 'GD', 'WRITTEN']);
  assert.throws(() => parseProcess([]), /at least one step/);
  assert.throws(() => parseProcess(['APTITUDE']), /not available/);
});

test('a drive can start with a written test and finish on L1', () => {
  const order = ['WRITTEN', 'GD', 'L1'];
  assert.deepEqual(locate([], order), { waitingAt: 'WRITTEN', outcome: 'IN_PROCESS' });
  assert.deepEqual(locate([
    { stage: 'WRITTEN', decision: 'CLEARED' },
    { stage: 'GD', decision: 'CLEARED' },
    { stage: 'L1', decision: 'SELECTED' },
  ], order), { waitingAt: null, outcome: 'SELECTED' });
  assert.deepEqual(allowedDecisions('L1', order), ['SELECTED', 'NOT_CLEARED', 'ON_HOLD']);
  assert.deepEqual(allowedDecisions('WRITTEN', order), ['CLEARED', 'NOT_CLEARED', 'ON_HOLD']);
});
