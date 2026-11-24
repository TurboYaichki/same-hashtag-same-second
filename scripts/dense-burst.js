const start = Date.UTC(2026, 1, 1);
const text = 'Городское метро добавило ночные рейсы после концерта #транспорт';

export function denseBurst(channelCount, postsPerChannel) {
  const posts = [];
  for (let second = 0; second < postsPerChannel; second++) {
    const published_at = new Date(start + second * 1000).toISOString();
    for (let channel = 0; channel < channelCount; channel++) {
      posts.push({
        channel_id: 'burst-' + channel,
        message_id: String(second + 1),
        published_at,
        text
      });
    }
  }
  return posts;
}
