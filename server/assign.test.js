import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNames, splitEvenly } from './assign.js';

test('200 students and 5 moderators is 40 each', () => {
  const ids = Array.from({ length: 200 }, (_, index) => index + 1);
  const buckets = splitEvenly(ids, 5);
  assert.deepEqual(buckets.map((bucket) => bucket.length), [40, 40, 40, 40, 40]);
  assert.equal(new Set(buckets.flat()).size, 200);
});

test('a remainder is given one each to the first moderators', () => {
  const buckets = splitEvenly([1, 2, 3, 4, 5, 6, 7], 3);
  assert.deepEqual(buckets, [[1, 2, 3], [4, 5], [6, 7]]);
});

test('fewer students than moderators leaves the later groups empty', () => {
  assert.deepEqual(splitEvenly([1, 2], 4).map((bucket) => bucket.length), [1, 1, 0, 0]);
});

test('names are read one per line and duplicates are dropped', () => {
  assert.deepEqual(parseNames('Priya Sharma\n\nAmit\npriya sharma\nNeha'), ['Priya Sharma', 'Amit', 'Neha']);
});
