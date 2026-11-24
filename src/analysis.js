export const defaults = Object.freeze({ windowSeconds: 120, minSimilarity: 0.55, episodeSeconds: 1800 });

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е');
}

function origin(value) {
  if (typeof value === 'string') return value.trim();
  const label = value?.channel_id ?? value?.name ?? value?.title;
  return typeof label === 'string' || typeof label === 'number' ? String(label).trim() : '';
}

function documents(posts) {
  const frequencies = new Map();
  const docs = posts.map(post => {
    const normalized = normalize(post.text).replace(/https?:\/\/\S+/gu, ' ');
    const tokens = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
    const counts = new Map();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    for (const token of counts.keys()) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    return {
      post,
      time: Date.parse(post.published_at),
      counts,
      signature: tokens.join(' '),
      hashtags: new Set(normalized.match(/#[\p{L}\p{N}_]+/gu) ?? []),
      origin: origin(post.forwarded_from)
    };
  });
  for (const doc of docs) {
    doc.vector = new Map([...doc.counts].map(([token, count]) => [
      token, (1 + Math.log(count)) * (1 + Math.log((1 + posts.length) / (1 + frequencies.get(token))))
    ]));
    const norm = Math.sqrt([...doc.vector.values()].reduce((sum, weight) => sum + weight ** 2, 0));
    for (const [token, weight] of doc.vector) doc.vector.set(token, weight / norm);
  }
  return docs.sort((a, b) => a.time - b.time);
}

function findMatches(docs, options) {
  const active = new Map();
  const matches = [];
  let first = 0;
  for (const right of docs) {
    while (docs[first].time < right.time - options.windowSeconds * 1000) {
      const expired = docs[first++];
      for (const term of expired.vector.keys()) {
        const set = active.get(term);
        set.delete(expired);
        if (!set.size) active.delete(term);
      }
    }
    const candidates = new Map();
    for (const [term, weight] of right.vector) {
      for (const left of active.get(term) ?? []) {
        if (left.post.channel_id === right.post.channel_id) continue;
        const candidate = candidates.get(left) ?? { score: 0, terms: [] };
        const contribution = weight * left.vector.get(term);
        candidate.score += contribution;
        candidate.terms.push([term, contribution]);
        candidates.set(left, candidate);
      }
    }
    for (const [left, candidate] of candidates) {
      const similarity = Math.min(1, candidate.score);
      if (similarity + 1e-12 < options.minSimilarity) continue;
      const sharedOrigin = Boolean(left.origin && right.origin && normalize(left.origin) === normalize(right.origin));
      matches.push({
        left: left.post,
        right: right.post,
        matched_at: right.post.published_at,
        delta_seconds: (right.time - left.time) / 1000,
        similarity,
        evidence: {
          shared_terms: candidate.terms.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([term]) => term),
          shared_hashtags: [...left.hashtags].filter(tag => right.hashtags.has(tag)),
          forwarded_from: [left.origin || null, right.origin || null],
          shared_forward_origin: sharedOrigin
        }
      });
    }
    for (const term of right.vector.keys()) {
      if (!active.has(term)) active.set(term, new Set());
      active.get(term).add(right);
    }
  }
  return matches;
}

function groupEpisodes(matches, signatures, seconds) {
  const episodes = [];
  const active = new Map();
  const duration = seconds * 1000;
  // A group can share a post or a normalized text with the next match, within its time span.
  const ordered = [...matches].sort((a, b) => Date.parse(a.left.published_at) - Date.parse(b.left.published_at));
  for (const match of ordered) {
    const start = Date.parse(match.left.published_at);
    const end = Date.parse(match.right.published_at);
    const keys = new Set([signatures.get(match.left), signatures.get(match.right)]);
    const candidates = new Set();
    for (const key of keys) {
      const recent = (active.get(key) ?? []).filter(episode => episode.matches.length && start - episode.start <= duration);
      active.set(key, recent);
      for (const episode of recent) {
        if (end - episode.start <= duration) candidates.add(episode);
      }
    }
    const byStart = [...candidates].sort((a, b) => a.start - b.start);
    const episode = byStart.shift() ?? { start, end, matches: [], signatures: new Set() };
    if (!episode.matches.length) episodes.push(episode);
    episode.end = Math.max(episode.end, end);
    for (const other of byStart) {
      if (Math.max(episode.end, other.end) - episode.start > duration) continue;
      episode.end = Math.max(episode.end, other.end);
      for (const previous of other.matches) episode.matches.push(previous);
      other.matches = [];
      for (const key of other.signatures) keys.add(key);
    }
    episode.matches.push(match);
    for (const key of keys) {
      if (episode.signatures.has(key)) continue;
      episode.signatures.add(key);
      const recent = active.get(key) ?? [];
      recent.push(episode);
      active.set(key, recent);
    }
  }
  return episodes.filter(episode => episode.matches.length).map((episode, index) => {
    const posts = new Set(episode.matches.flatMap(match => [match.left, match.right]));
    return {
      id: index + 1,
      starts_at: new Date(episode.start).toISOString(),
      ends_at: new Date(episode.end).toISOString(),
      channels: [...new Set([...posts].map(post => post.channel_id))].sort(),
      matches: episode.matches
    };
  });
}

function buildLinks(episodes, signatures) {
  const links = new Map();
  for (const episode of episodes) {
    const byPair = new Map();
    for (const match of episode.matches) {
      const channels = [match.left.channel_id, match.right.channel_id].sort();
      const key = JSON.stringify(channels);
      if (!links.has(key)) links.set(key, { key, channels, episodes: [] });
      if (!byPair.has(key)) byPair.set(key, []);
      byPair.get(key).push(match);
    }
    for (const [key, matches] of byPair) {
      links.get(key).episodes.push({ ...episode, matches });
    }
  }
  return [...links.values()].map(link => {
    const equivalentStory = new Set();
    const dates = new Set();
    let score = 0;
    let episodeCount = 0;
    for (const episode of link.episodes) {
      const story = new Set(episode.matches.flatMap(match => [signatures.get(match.left), signatures.get(match.right)]));
      const repeatedText = [...story].some(signature => equivalentStory.has(signature));
      for (const signature of story) equivalentStory.add(signature);
      const sharedOrigin = episode.matches.every(match => match.evidence.shared_forward_origin);
      episode.repeated_text = repeatedText;
      episode.shared_forward_origin = sharedOrigin;
      episode.weight = repeatedText ? 0 : (2 / episode.channels.length) * (sharedOrigin ? 0.5 : 1);
      if (!repeatedText) {
        episodeCount++;
        dates.add(episode.starts_at.slice(0, 10));
        score += episode.weight;
      }
    }
    return { ...link, episode_count: episodeCount, dates: [...dates], score };
  }).sort((a, b) => b.score - a.score || b.episode_count - a.episode_count || a.key.localeCompare(b.key));
}

function validateDetectionOptions(options) {
  if (!Number.isFinite(options.windowSeconds) || options.windowSeconds < 0 ||
      !Number.isFinite(options.minSimilarity) || options.minSimilarity <= 0 || options.minSimilarity > 1) {
    throw new RangeError('Check the time window and similarity threshold.');
  }
}

export function detectMatches(posts, settings = {}) {
  const options = { ...defaults, ...settings };
  validateDetectionOptions(options);
  return findMatches(documents(posts), options);
}

export function analyze(posts, settings = {}) {
  const options = { ...defaults, ...settings };
  validateDetectionOptions(options);
  if (!Number.isFinite(options.episodeSeconds) || options.episodeSeconds < options.windowSeconds) {
    throw new RangeError('Episode duration must be at least as long as the comparison window.');
  }
  const docs = documents(posts);
  const signatures = new Map(docs.map(doc => [doc.post, doc.signature]));
  const matches = findMatches(docs, options);
  const episodes = groupEpisodes(matches, signatures, options.episodeSeconds);
  return { matches, episodes, links: buildLinks(episodes, signatures) };
}
