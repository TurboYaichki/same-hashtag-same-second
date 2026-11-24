import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, detectMatches } from '../src/analysis.js';
import { denseBurst } from '../scripts/dense-burst.js';

test('a dense burst returns every cross-channel pair exactly once', () => {
  const posts = denseBurst(12, 12);
  const matches = detectMatches(posts);
  assert.equal(matches.length, 66 * 12 ** 2);

  const pairs = new Set();
  for (const { left, right, delta_seconds } of matches) {
    assert.notEqual(left.channel_id, right.channel_id);
    assert.ok(delta_seconds >= 0 && delta_seconds <= 11);
    const endpoints = [left, right].map(post => post.channel_id + '/' + post.message_id).sort();
    pairs.add(endpoints.join('|'));
  }
  assert.equal(pairs.size, matches.length);
});

test('the standalone baseline yields the same pairs as the full analysis', () => {
  const posts = denseBurst(3, 4);
  const settings = { windowSeconds: 1, minSimilarity: 1 };
  assert.deepEqual(detectMatches(posts, settings), analyze(posts, settings).matches);
});
