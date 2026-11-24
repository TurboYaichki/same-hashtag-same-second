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
  return new Date(value).toISOString();
}

export function readPosts(source) {
  const posts = [];
  const errors = [];
  const seen = new Set();
  let duplicates = 0;
  for (const [index, line] of source.replace(/^\uFEFF/u, '').split(/\r?\n/u).entries()) {
    if (!line.trim()) continue;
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
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      posts.push(post);
    } catch (error) {
      errors.push({ line: index + 1, message: error instanceof SyntaxError ? 'некорректный JSON' : error.message });
    }
  }
  return { posts, duplicates, errors };
}
