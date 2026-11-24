import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze } from '../src/analysis.js';

const post = (channel_id, metadata = {}) => ({
  channel_id,
  message_id: '1',
  published_at: '2026-02-01T09:00:00Z',
  text: 'Объявлено время открытия музея',
  ...metadata
});

test('a forwarded post can match a post without forwarding or media metadata', () => {
  const source = { channel_id: '@museum', message_id: '42' };
  const original = post('A', { forwarded_from: source, media_path: 'missing.jpg' });
  const copy = post('B');
  const { matches: [match], links: [link] } = analyze([original, copy]);

  assert.deepEqual(match.left.forwarded_from, source);
  assert.deepEqual(match.evidence.forwarded_from, ['@museum', null]);
  assert.equal(match.evidence.shared_forward_origin, false);
  assert.equal(link.score, 1);
});

test('different forwarding sources do not reduce the weight of a text match', () => {
  const { matches: [match], links: [link] } = analyze([
    post('A', { forwarded_from: '@museum' }),
    post('B', { forwarded_from: { channel_id: '@city', message_id: '42' } })
  ]);

  assert.deepEqual(match.evidence.forwarded_from, ['@museum', '@city']);
  assert.equal(match.evidence.shared_forward_origin, false);
  assert.equal(link.score, 1);
});
