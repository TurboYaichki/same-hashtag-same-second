const id = value => {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Number.isSafeInteger(value)) return String(value);
  throw new Error('ожидается непустой ID');
};

function timestamp(value) {
  const iso = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;
  const datePart = typeof value === 'string' && value.match(iso)?.[1];
  const date = datePart && new Date(datePart);
  if (!date || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== datePart) {
    throw new Error('published_at должен содержать дату ISO 8601 и часовой пояс');
  }
  const utc = new Date(value).toISOString();
  if (!/^\d{4}-/u.test(utc)) throw new Error('published_at выходит за диапазон дат UTC');
  return utc;
}

export function readPosts(source) {
  const posts = [];
  const errors = [];
  const skipped = [];
  const firstLineByPost = new Map();
  let duplicates = 0;
  for (const [index, line] of source.replace(/^\uFEFF/u, '').split(/\r?\n/u).entries()) {
    if (!line.trim()) continue;
    const lineNumber = index + 1;
    try {
      const row = JSON.parse(line);
      if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.text !== 'string') {
        throw new Error('ожидается объект со строковым полем text');
      }
      const post = {
        ...row,
        channel_id: id(row.channel_id),
        message_id: id(row.message_id),
        published_at: timestamp(row.published_at)
      };
      const key = JSON.stringify([post.channel_id, post.message_id]);
      const firstLine = firstLineByPost.get(key);
      if (firstLine !== undefined) {
        duplicates++;
        skipped.push({
          line: lineNumber, reason: 'duplicate', firstLine,
          message: 'дубликат поста, сохранена строка ' + firstLine
        });
        continue;
      }
      firstLineByPost.set(key, lineNumber);
      posts.push(post);
    } catch (error) {
      const diagnostic = {
        line: lineNumber, message: error instanceof SyntaxError ? 'некорректный JSON' : error.message
      };
      errors.push(diagnostic);
      skipped.push({ ...diagnostic, reason: 'invalid' });
    }
  }
  return { posts, duplicates, errors, skipped };
}
