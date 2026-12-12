import assert from 'node:assert/strict';
import test from 'node:test';
import { fragment, locate, move, total, trim } from './montage.ts';

const a = { videoId: 'A', songStartS: 1, durationS: 8, videoStartS: 5 };
const b = { videoId: 'B', songStartS: 4, durationS: 6, videoStartS: 0 };
const first = fragment(1, [], a, 2);
const second = fragment(2, [first], b, first.end);

test('continuous cuts respect each camera’s coverage', () => {
  assert.deepEqual([first.start, first.end, second.start, second.end], [2, 7, 7, 10]);
  assert.equal(total([first, second]), 8);
  assert.deepEqual(locate([first, second], 5), { index: 1, time: 7 });
});

test('scrubbing follows reordered and repeated sources', () => {
  const repeat = fragment(3, [first, second], a, second.end);
  const list = move([first, second, repeat], 1, 0);
  assert.deepEqual(locate(list, 1), { index: 0, time: 8 });
  assert.deepEqual(locate(list, 4), { index: 1, time: 3 });
  assert.deepEqual(locate(list, 9), { index: 2, time: 2 });
});

test('trim bounds, minimum length and export limits', () => {
  assert.equal(trim([first], 0, 'start', -5)[0].start, 1);
  assert.equal(trim([first], 0, 'end', 100)[0].end, 9);
  assert.equal(trim([first], 0, 'start', 10)[0].start, 6.75);
  assert.equal(fragment(4, Array(24).fill(first), a, 2), undefined);
  const full = Array(20).fill({ ...first, end: 8 });
  assert.equal(total(trim(full, 0, 'end', 10)), 120);
  assert.equal(fragment(5, full, a, 2), undefined);
});
