import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { analyze } from '../src/analysis.js';
import { readPosts } from '../src/import.js';

const post = (channel_id, message_id, at, text, forwarded_from) => ({
  channel_id, message_id, published_at: '2026-02-' + at + 'Z', text, forwarded_from
});

test('import converts offsets, keeps the first valid duplicate and reports invalid lines', () => {
  const row = { channel_id: 'A', message_id: 42, published_at: '2026-02-01T11:00:00+02:00', text: 'news' };
  const input = '\uFEFF' + JSON.stringify(row) + '\r\n' + JSON.stringify({ ...row, text: 'later' }) + '\n{' +
    '\n' + JSON.stringify({ ...row, published_at: '2026-02-30T11:00:00Z' });
  const result = readPosts(input);
  assert.deepEqual(result.posts, [{ ...row, message_id: '42', published_at: '2026-02-01T09:00:00.000Z' }]);
  assert.equal(result.duplicates, 1);
  assert.deepEqual(result.errors.map(error => error.line), [3, 4]);
});

test('matches include the time boundary, posts, shared terms and forwarding evidence', () => {
  const a = post('A', '1', '01T00:00:00', 'Сегодня открылась выставка #афиша', { channel_id: '@Source' });
  const b = post('B', '1', '01T00:02:00', 'Сегодня открылась выставка #афиша', '@source');
  const sameChannel = post('A', '2', '01T00:00:00', a.text);
  const late = post('C', '1', '01T00:02:00.001', a.text);
  const empty = post('D', '1', '01T00:00:00', '');
  const { matches, links } = analyze([b, empty, a, sameChannel, late], { minSimilarity: 1 });
  const match = matches.find(match => match.left === a);
  assert.equal(match.right, b);
  assert.equal(match.matched_at, b.published_at);
  assert.equal(match.delta_seconds, 120);
  assert.ok(match.evidence.shared_terms.includes('выставка'));
  assert.deepEqual(match.evidence.shared_hashtags, ['#афиша']);
  assert.equal(match.evidence.shared_forward_origin, true);
  assert.ok(matches.every(match => match.left.channel_id !== match.right.channel_id));
  assert.ok(matches.every(match => match.left !== empty && match.right !== empty));
  assert.ok(!links.some(link => link.channels.join('') === 'AC'));
});

test('same story contributes once, even when its text is copied on another day', () => {
  const common = 'Открыт новый мост #река';
  const posts = [
    post('A', '1', '01T00:00:00', common), post('B', '1', '01T00:00:01', common),
    post('A', '2', '01T00:00:02', common), post('B', '2', '02T00:00:00', common),
    post('A', '3', '02T00:00:01', common)
  ];
  const { links } = analyze(posts);
  assert.equal(links[0].episodes.length, 2);
  assert.equal(links[0].episodes[0].matches.length, 2);
  assert.equal(links[0].episodes[1].repeated_text, true);
  assert.equal(links[0].episode_count, 1);
  assert.equal(links[0].score, 1);
});

for (const [file, recurring, forwarded, independent] of [
  ['posts.jsonl', ['Городская сводка', 'Север · сегодня'], 'Вечерний выпуск/Утренний дайджест', ['Садовый календарь', 'Шахматный клуб']],
  ['demo-en.jsonl', ['City Dispatch', 'Northside Today'], 'Evening Bulletin/Morning Digest', ['Garden Calendar', 'Chess Club']]
]) {
  test(file + ' ranks recurring synchronization above a widespread forwarded news item', async () => {
    const input = await readFile(new URL('../data/examples/' + file, import.meta.url), 'utf8');
    const { posts, errors } = readPosts(input);
    const { matches, links, episodes } = analyze(posts);
    assert.equal(errors.length, 0);
    assert.equal(posts.length, 17);
    assert.equal(matches.length, 26);
    assert.equal(episodes.length, 4);
    assert.deepEqual(links[0].channels, recurring);
    assert.equal(links[0].episode_count, 3);
    assert.equal(links[0].dates.length, 3);
    assert.equal(links[0].score, 3);
    assert.equal(links[0].episodes.flatMap(episode => episode.matches).length, 4);
    const sharedNews = links.find(link => link.channels.join('/') === forwarded);
    assert.equal(sharedNews.episodes[0].matches.length, 9);
    assert.equal(sharedNews.episode_count, 1);
    assert.equal(sharedNews.score, 0.25);
    assert.ok(links.slice(1).every(link => link.episode_count === 1 && link.score === 0.25));
    assert.ok(links.every(link => link.channels.every(channel => !independent.includes(channel))));
  });
}

test('zero-width window compares texts published at the same instant', () => {
  const first = post('A', '1', '01T00:00:00', 'пожарная тревога');
  const second = post('B', '1', '01T00:00:00', 'пожарная тревога');
  const next = post('C', '1', '01T00:00:00.001', 'пожарная тревога');
  const result = analyze([first, second, next], { windowSeconds: 0 });
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].delta_seconds, 0);
  assert.deepEqual(analyze([]), { matches: [], episodes: [], links: [] });
});
