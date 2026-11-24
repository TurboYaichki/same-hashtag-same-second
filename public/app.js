import { analyze, defaults } from '/src/analysis.js';
import { readPosts } from '/src/import.js';

const get = id => document.getElementById(id);
const form = get('controls');
const canvas = get('graph');
const context = canvas.getContext('2d');
const decimal = new Intl.NumberFormat('ru', { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat('ru', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC'
});
const time = value => dateFormat.format(new Date(value)) + ' UTC';
const title = link => link.channels.join(' ↔ ');
let result;
let analysisSettings;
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
  if (forwardedFrom) card.append(element('p', 'Переслано из ' + forwardedFrom, 'meta'));
  if (typeof post.url === 'string') {
    const url = URL.canParse(post.url) && new URL(post.url);
    if (url && ['https:', 'http:'].includes(url.protocol)) {
      const link = element('a', 'Открыть публикацию');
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
  card.append(element('h3', 'Сходство ' + decimal.format(match.similarity * 100) + '% · Δ ' + decimal.format(match.delta_seconds) + ' с'));
  card.append(element('p', 'Признаки совпадения · общие слова: ' + evidence.shared_terms.join(', '), 'meta'));
  if (evidence.shared_hashtags.length) {
    card.append(element('p', 'Общие хештеги · ' + evidence.shared_hashtags.join(', '), 'meta'));
  }
  if (evidence.shared_forward_origin) {
    card.append(element('p', 'Обе публикации пересланы из одного источника.', 'meta'));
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
  const summary = 'Пар постов · ' + link.pairCount + '    |    Независимых эпизодов · ' + link.episode_count + '    |    Дней UTC · ' + link.dates.length +
    '    |    Балл связи · ' + decimal.format(link.score);
  details.append(element('h2', title(link)), element('p', summary, 'meta'));
  details.append(element('p', 'Балл суммирует веса эпизодов. У массовой новости и пересылок из общего источника вес ниже. Совпадения служат сигналом для ручной проверки.', 'hint'));
  const timeline = element('ol', '', 'timeline');
  for (const [index, episode] of link.episodes.entries()) {
    const item = element('li');
    const entry = element('details');
    entry.open = index === 0;
    entry.append(element('summary', time(episode.starts_at) + ' · пар ' + episode.matches.length));
    const explanation = episode.repeated_text ? 'Повтор текста из предыдущего эпизода.' :
      'Каналов в эпизоде · ' + episode.channels.length + '    |    Вес · ' + decimal.format(episode.weight);
    entry.append(element('p', explanation, 'meta'));
    entry.append(element('p', 'Последняя публикация эпизода · ' + time(episode.ends_at), 'meta'));
    entry.addEventListener('toggle', () => {
      if (!entry.open || entry.querySelector('.match')) return;
      const matches = [...episode.matches].sort((a, b) => a.matched_at.localeCompare(b.matched_at));
      for (const match of matches) entry.append(matchCard(match));
    });
    item.append(entry);
    timeline.append(item);
  }
  details.append(timeline);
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
  for (const link of edges) {
    const [a, b] = link.channels.map(channel => points.get(channel));
    const selected = link.key === selectedKey;
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.strokeStyle = selected ? '#14664f' : '#8da9a0';
    context.lineWidth = Math.min(9, 1 + Math.sqrt(link.rankValue) * 2);
    context.stroke();
    segments.push({ a, b, key: link.key });
  }
  for (const [channel, point] of points) {
    const selected = edges.at(-1)?.channels.includes(channel);
    context.beginPath();
    context.arc(point.x, point.y, selected ? 7 : 5, 0, Math.PI * 2);
    context.fillStyle = selected ? '#14664f' : '#53746a';
    context.fill();
    if (channels.length <= 24 || selected) {
      context.font = selected ? '650 12px system-ui' : '12px system-ui';
      context.textAlign = 'center';
      context.fillStyle = '#17242c';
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
  const minimumEpisodes = get('episodes').valueAsNumber;
  const rankByPairs = get('ranking').value === 'pairs';
  visibleLinks = result.links.filter(link => link.episode_count >= minimumEpisodes).map(link => {
    const pairCount = link.episodes.reduce((total, episode) => total + episode.matches.length, 0);
    return { ...link, pairCount, rankValue: rankByPairs ? pairCount : link.score };
  }).sort((a, b) => b.rankValue - a.rankValue);
  get('results').hidden = false;
  const empty = get('empty');
  get('export').hidden = !result.matches.length;
  empty.hidden = visibleLinks.length > 0;
  empty.textContent = result.matches.length ? 'Нет связей при выбранном минимуме эпизодов.' : 'Совпадений в заданном окне и при выбранном пороге не найдено.';
  canvas.hidden = !visibleLinks.length;
  const buttons = get('links');
  buttons.replaceChildren();
  for (const link of visibleLinks) {
    const button = element('button', '', 'link');
    button.type = 'button';
    button.dataset.key = link.key;
    const ranking = rankByPairs ? 'Пар: ' + link.pairCount : 'Балл: ' + decimal.format(link.score);
    button.append(element('span', title(link)), element('span', ranking));
    button.addEventListener('click', () => select(link.key));
    buttons.append(button);
  }
  select(visibleLinks.some(link => link.key === selectedKey) ? selectedKey : visibleLinks[0]?.key);
}

canvas.addEventListener('click', event => {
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
  if (closest) select(closest);
});
new ResizeObserver(drawGraph).observe(canvas);

async function run(useDemo) {
  if (!form.reportValidity()) return;
  const buttons = form.querySelectorAll('button');
  for (const button of buttons) button.disabled = true;
  const status = get('status');
  const errors = get('errors');
  errors.hidden = true;
  errors.replaceChildren();
  get('results').hidden = true;
  result = null;
  status.textContent = 'Анализируем публикации…';
  try {
    const file = get('file').files[0];
    let input;
    if (file && !useDemo) {
      input = await file.text();
    } else {
      const response = await fetch('/data/examples/posts.jsonl');
      if (!response.ok) throw new Error('Не удалось загрузить синтетический пример.');
      input = await response.text();
    }
    const imported = readPosts(input);
    const report = 'Постов · ' + imported.posts.length + '    |    Дубликатов · ' + imported.duplicates +
      '    |    Ошибок · ' + imported.errors.length;
    for (const error of imported.errors.slice(0, 8)) {
      errors.append(element('li', 'Строка ' + error.line + ' · ' + error.message));
    }
    if (imported.errors.length > 8) errors.append(element('li', 'Остальных ошибок · ' + (imported.errors.length - 8)));
    errors.hidden = !imported.errors.length;
    if (!imported.posts.length) throw new Error('В файле нет корректных публикаций. ' + report);
    const windowSeconds = get('window').valueAsNumber;
    analysisSettings = {
      windowSeconds,
      minSimilarity: get('threshold').valueAsNumber / 100,
      episodeSeconds: Math.max(defaults.episodeSeconds, windowSeconds)
    };
    result = analyze(imported.posts, analysisSettings);
    status.textContent = (file && !useDemo ? file.name : 'Синтетический пример') +
      '    |    ' + report + '    |    Совпадений · ' + result.matches.length;
    render();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  run(false);
});
get('demo').addEventListener('click', () => {
  get('file').value = '';
  run(true);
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
  link.download = 'telegram-matches.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
