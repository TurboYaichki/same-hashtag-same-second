import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { defaults, detectMatches } from '../src/analysis.js';
import { denseBurst } from './dense-burst.js';

const channels = 20;
const postsPerChannel = 20;
const runs = 7;
const posts = denseBurst(channels, postsPerChannel);
const { windowSeconds, minSimilarity } = defaults;
const settings = { windowSeconds, minSimilarity };
const expected = channels * (channels - 1) / 2 * postsPerChannel ** 2;

assert.equal(detectMatches(posts, settings).length, expected);
const timings = [];
for (let run = 0; run < runs; run++) {
  const start = performance.now();
  const count = detectMatches(posts, settings).length;
  timings.push(performance.now() - start);
  assert.equal(count, expected);
}

const round = ms => Number(ms.toFixed(2));
const sorted = [...timings].sort((a, b) => a - b);
console.log(JSON.stringify({
  node: process.version,
  platform: process.platform + ' ' + process.arch,
  cpu: cpus()[0]?.model,
  posts: posts.length,
  channels,
  posts_per_channel: postsPerChannel,
  burst_seconds: postsPerChannel - 1,
  window_seconds: windowSeconds,
  min_similarity: minSimilarity,
  matches: expected,
  warmup_runs: 1,
  measured_runs: runs,
  timings_ms: timings.map(round),
  median_ms: round(sorted[Math.floor(runs / 2)]),
  min_ms: round(sorted[0]),
  max_ms: round(sorted.at(-1))
}, null, 2));
