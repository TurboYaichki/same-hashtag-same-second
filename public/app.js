import { analyze, defaults } from '/src/analysis.js';
import { readPosts } from '/src/import.js';

const get = id => document.getElementById(id);
const avatarToggle = get('avatar-toggle');
const [primaryAvatar, alternateAvatar] = avatarToggle.querySelectorAll('img');
avatarToggle.addEventListener('click', () => {
  const showAlternate = alternateAvatar.hidden;
  primaryAvatar.hidden = showAlternate;
  alternateAvatar.hidden = !showAlternate;
  avatarToggle.setAttribute('aria-pressed', String(showAlternate));
});
const form = get('controls');
const fileInput = get('file');
const analyzeButton = get('analyze');
const canvas = get('graph');
const context = canvas.getContext('2d');
const decimal = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC'
});
const time = value => dateFormat.format(new Date(value)) + ' UTC';
const title = link => link.channels.join(' ↔ ');
let result;
let analysisSettings;
let demoLoaded = false;
let visibleLinks = [];
let selectedKey;
let segments = [];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function postCard(post, forwardedFrom) {
  const card = element('article', '', 'post');
  card.append(element('h3', post.channel_id + ' · #' + post.message_id));
  card.append(element('p', time(post.published_at), 'meta'));
  card.append(element('p', post.text, 'post-text'));
  if (forwardedFrom) card.append(element('p', 'Forwarded from ' + forwardedFrom, 'meta'));
  if (typeof post.url === 'string') {
    const url = URL.canParse(post.url) && new URL(post.url);
    if (url && ['https:', 'http:'].includes(url.protocol)) {
      const link = element('a', 'Open original post');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.append(link);
    }
  }
  return card;
}

function matchCard(match) {
  const card = element('article', '', 'match');
  const { evidence } = match;
  const heading = element('div', '', 'match-heading');
  heading.append(
    element('h3', 'Similarity ' + decimal.format(match.similarity * 100) + '%'),
    element('span', 'Time gap ' + decimal.format(match.delta_seconds) + ' s', 'match-time')
  );
  card.append(heading);
  card.append(element('p', 'Shared words: ' + evidence.shared_terms.join(', '), 'meta'));
  if (evidence.shared_hashtags.length) {
    card.append(element('p', 'Shared hashtags: ' + evidence.shared_hashtags.join(', '), 'meta'));
  }
  if (evidence.shared_forward_origin) {
    card.append(element('p', 'Both posts were forwarded from the same source.', 'meta'));
  }
  const posts = element('div', '', 'posts');
  posts.append(postCard(match.left, evidence.forwarded_from[0]), postCard(match.right, evidence.forwarded_from[1]));
  card.append(posts);
  return card;
}

function showDetails(link) {
  const details = get('details');
  details.hidden = !link;
  details.replaceChildren();
  if (!link) return;
  details.append(element('p', 'Selected link', 'detail-label'), element('h2', title(link)));
  const metrics = element('dl', '', 'detail-metrics');
  for (const [label, value] of [
    ['Post pairs', link.pairCount],
    ['Episodes', link.episode_count],
    ['Days (UTC)', link.dates.length],
    ['Link score', link.score]
  ]) {
    const metric = element('div');
    metric.append(element('dt', label), element('dd', decimal.format(value)));
    metrics.append(metric);
  }
  details.append(metrics);
  details.append(element('p', 'The score adds up episode weights. Widely shared stories and posts forwarded from a common source carry less weight. Review the matched posts before drawing conclusions.', 'hint'));
  const timeline = element('ol', '', 'timeline');
  for (const [index, episode] of link.episodes.entries()) {
    const item = element('li');
    const entry = element('details');
    entry.open = index === 0;
    entry.append(element('summary', time(episode.starts_at) + ' · ' + episode.matches.length + (episode.matches.length === 1 ? ' pair' : ' pairs')));
    const explanation = episode.repeated_text ? 'Text repeated from an earlier episode.' :
      'Channels in episode: ' + episode.channels.length + ' · Weight: ' + decimal.format(episode.weight);
    entry.append(element('p', explanation, 'meta'));
    entry.append(element('p', 'Last post in episode: ' + time(episode.ends_at), 'meta'));
    entry.addEventListener('toggle', () => {
      if (!entry.open || entry.querySelector('.match')) return;
      const matches = [...episode.matches].sort((a, b) => a.matched_at.localeCompare(b.matched_at));
      for (const match of matches) entry.append(matchCard(match));
    });
    item.append(entry);
    timeline.append(item);
  }
  details.append(element('h3', 'Episode timeline', 'timeline-heading'), timeline);
}

function drawGraph() {
  if (!visibleLinks.length || canvas.hidden) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  const channels = [...new Set(visibleLinks.flatMap(link => link.channels))].sort();
  const points = new Map();
  const left = Math.min(78, width * 0.23);
  const top = 44;
  for (const [index, channel] of channels.entries()) {
    const angle = channels.length === 2 ? index * Math.PI : index * 2 * Math.PI / channels.length - Math.PI / 2;
    points.set(channel, {
      x: width / 2 + Math.cos(angle) * (width / 2 - left),
      y: height / 2 + Math.sin(angle) * (height / 2 - top)
    });
  }
  segments = [];
  const edges = [...visibleLinks].sort((a, b) => Number(a.key === selectedKey) - Number(b.key === selectedKey));
  context.lineCap = 'round';
  for (const link of edges) {
    const [a, b] = link.channels.map(channel => points.get(channel));
    const selected = link.key === selectedKey;
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.strokeStyle = selected ? '#5539be' : '#b5a6d8';
    context.lineWidth = Math.min(9, 1 + Math.sqrt(link.rankValue) * 2);
    context.stroke();
    segments.push({ a, b, key: link.key });
  }
  for (const [channel, point] of points) {
    const selected = edges.at(-1)?.channels.includes(channel);
    context.beginPath();
    context.arc(point.x, point.y, selected ? 7 : 5, 0, Math.PI * 2);
    context.fillStyle = selected ? '#5539be' : '#7f6ca7';
    context.fill();
    if (channels.length <= 24 || selected) {
      context.font = selected ? '650 12px system-ui' : '12px system-ui';
      context.textAlign = 'center';
      context.fillStyle = '#302449';
      const label = channel.length <= 22 ? channel : channel.slice(0, 21) + '…';
      context.fillText(label, point.x, point.y - 12, left * 1.9);
    }
  }
}

function select(key) {
  selectedKey = key;
  for (const button of get('links').children) {
    button.setAttribute('aria-pressed', String(button.dataset.key === key));
  }
  showDetails(visibleLinks.find(link => link.key === key));
  drawGraph();
}

function render() {
  if (!result) return;
  const episodes = get('episodes');
  const minimumEpisodes = episodes.validity.valid ? episodes.valueAsNumber : 1;
  const rankByPairs = get('ranking').value === 'pairs';
  visibleLinks = result.links.filter(link => link.episode_count >= minimumEpisodes).map(link => {
    const pairCount = link.episodes.reduce((total, episode) => total + episode.matches.length, 0);
    return { ...link, pairCount, rankValue: rankByPairs ? pairCount : link.score };
  }).sort((a, b) => b.rankValue - a.rankValue);
  get('results').hidden = false;
  const hasLinks = visibleLinks.length > 0;
  const hasMatches = result.matches.length > 0;
  get('export').hidden = !result.matches.length;
  get('graph-options').hidden = !hasMatches;
  get('graph-box').hidden = !hasLinks;
  get('links-heading').hidden = !hasLinks;
  get('timeline-jump').hidden = !hasLinks;
  get('visible-count').textContent = decimal.format(visibleLinks.length);
  get('empty').hidden = hasLinks;
  get('empty-title').textContent = hasMatches ? 'No links pass the filter' : 'No matches found';
  get('empty-hint').textContent = hasMatches
    ? 'Lower the minimum episode count to show more links.'
    : 'Try a longer time window or a lower similarity threshold in Analysis settings.';
  get('reset-filter').hidden = !hasMatches;
  const buttons = get('links');
  buttons.replaceChildren();
  for (const link of visibleLinks) {
    const button = element('button', '', 'link');
    button.type = 'button';
    button.dataset.key = link.key;
    const ranking = rankByPairs ? 'Pairs: ' + link.pairCount : 'Score: ' + decimal.format(link.score);
    button.append(element('span', title(link)), element('span', ranking, 'link-score'));
    button.addEventListener('click', () => select(link.key));
    buttons.append(button);
  }
  select(visibleLinks.some(link => link.key === selectedKey) ? selectedKey : visibleLinks[0]?.key);
}

function edgeAt(event) {
  const bounds = canvas.getBoundingClientRect();
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;
  let closest;
  let best = 9;
  for (const { a, b, key } of segments) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy);
    if (t <= 0 || t >= 1) continue;
    const distance = Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
    if (distance < best) {
      best = distance;
      closest = key;
    }
  }
  return closest;
}
canvas.addEventListener('click', event => {
  const key = edgeAt(event);
  if (key) select(key);
});
canvas.addEventListener('pointermove', event => canvas.classList.toggle('edge-hover', Boolean(edgeAt(event))));
canvas.addEventListener('pointerleave', () => canvas.classList.remove('edge-hover'));
new ResizeObserver(drawGraph).observe(canvas);

function updateSource() {
  const file = fileInput.files[0];
  const name = get('file-name');
  name.hidden = !file;
  name.textContent = file?.name ?? '';
  analyzeButton.hidden = !file && !demoLoaded;
  analyzeButton.textContent = file ? 'Analyze' : 'Run again';
}

async function run(useDemo) {
  if (!form.checkValidity()) {
    form.querySelector('details').open = true;
    form.reportValidity();
    return;
  }
  const file = useDemo ? null : fileInput.files[0];
  if (!file && !useDemo && !demoLoaded) return;
  const buttons = form.querySelectorAll('button');
  for (const button of buttons) button.disabled = true;
  fileInput.disabled = true;
  const status = get('status');
  const errors = get('errors');
  errors.hidden = true;
  errors.replaceChildren();
  get('results').hidden = true;
  result = null;
  selectedKey = undefined;
  status.hidden = false;
  delete status.dataset.kind;
  status.textContent = 'Analyzing posts…';
  try {
    let input;
    if (file) {
      input = await file.text();
    } else {
      const response = await fetch('/data/examples/demo-en.jsonl');
      if (!response.ok) throw new Error('Could not load the demo dataset.');
      input = await response.text();
    }
    const imported = readPosts(input);
    const report = 'Posts: ' + imported.posts.length + ' · Duplicates: ' + imported.duplicates +
      ' · Errors: ' + imported.errors.length;
    const lines = imported.skipped;
    for (const row of lines.slice(0, 8)) {
      errors.append(element('li', 'Line ' + row.line + ' · ' + row.message));
    }
    if (lines.length > 8) errors.append(element('li', 'Other skipped rows: ' + (lines.length - 8)));
    errors.hidden = !lines.length;
    if (!imported.posts.length) throw new Error('The file contains no valid posts. ' + report);
    const windowSeconds = get('window').valueAsNumber;
    analysisSettings = {
      windowSeconds,
      minSimilarity: get('threshold').valueAsNumber / 100,
      episodeSeconds: Math.max(defaults.episodeSeconds, windowSeconds)
    };
    result = analyze(imported.posts, analysisSettings);
    demoLoaded = !file;
    get('result-source').textContent = (file?.name ?? 'Demo dataset') +
      ' · ' + analysisSettings.windowSeconds + ' s · minimum similarity ' + get('threshold').value + '%';
    get('post-count').textContent = decimal.format(imported.posts.length);
    get('channel-count').textContent = decimal.format(new Set(imported.posts.map(post => post.channel_id)).size);
    get('match-count').textContent = decimal.format(result.matches.length);
    get('link-count').textContent = decimal.format(result.links.length);
    status.textContent = lines.length ? 'Skipped rows: ' + lines.length : 'Analysis complete.';
    render();
  } catch (error) {
    status.dataset.kind = 'error';
    status.textContent = error.message;
  } finally {
    for (const button of buttons) button.disabled = false;
    fileInput.disabled = false;
    updateSource();
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  run(false);
});
get('demo').addEventListener('click', () => {
  fileInput.value = '';
  updateSource();
  run(true);
});
fileInput.addEventListener('change', updateSource);
get('reset-filter').addEventListener('click', () => {
  get('episodes').value = '1';
  render();
  get('episodes').focus();
});
get('episodes').addEventListener('input', () => {
  if (get('episodes').validity.valid) render();
});
get('ranking').addEventListener('change', () => {
  selectedKey = undefined;
  render();
});
get('export').addEventListener('click', () => {
  if (!result) return;
  const data = JSON.stringify({ settings: analysisSettings, ...result }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const link = element('a');
  link.href = url;
  link.download = 'petrik-matches.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
