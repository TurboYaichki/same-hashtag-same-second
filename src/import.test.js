import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readPosts } from './import.js';

const source = {
  channel_id: 'public_channel',
  message_id: 34,
  published_at: '2025-07-31T00:15:02-02:30',
  text: '',
  forwarded_from: { channel_id: 'public_source', message_id: '25' },
  media_path: 'photos/post.jpg'
};

test('time normalization preserves optional data and reports each skipped source row', () => {
  const input = [
    '\uFEFF' + JSON.stringify(source),
    '',
    JSON.stringify({ ...source, message_id: '34', text: 'duplicate' }),
    '{invalid',
    JSON.stringify({ ...source, channel_id: 'other_channel' }),
    JSON.stringify({ ...source, published_at: '2025-07-31T00:15:02' }),
    ''
  ].join('\r\n');
  const result = readPosts(input);
  assert.deepEqual(result.posts[0], {
    ...source, message_id: '34', published_at: '2025-07-31T02:45:02.000Z'
  });
  assert.equal(result.posts.length, 2);
  assert.equal(result.duplicates, 1);
  assert.deepEqual(result.errors.map(row => row.line), [4, 6]);
  assert.deepEqual(result.skipped.map(({ line, reason, firstLine }) => [line, reason, firstLine]), [
    [3, 'duplicate', 1], [4, 'invalid', undefined], [6, 'invalid', undefined]
  ]);
});

test('keeps the first valid row when an earlier copy has an impossible date or timezone', () => {
  const rows = [
    { ...source, published_at: '2025-02-29T00:00:00Z' },
    { ...source, published_at: '2025-07-31T00:00:00+03:99' },
    { ...source, published_at: '9999-12-31T23:59:59-02:00' },
    source
  ];
  const result = readPosts(rows.map(row => JSON.stringify(row)).join('\n'));
  assert.equal(result.posts.length, 1);
  assert.deepEqual(result.skipped.map(row => row.reason), ['invalid', 'invalid', 'invalid']);
});

test('the merged JSONL example imports cleanly', async () => {
  const input = await readFile(new URL('../data/examples/posts.jsonl', import.meta.url), 'utf8');
  const result = readPosts(input);
  assert.ok(result.posts.length >= 13);
  assert.equal(result.duplicates, 0);
  assert.deepEqual(result.skipped, []);
});
