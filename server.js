import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const routes = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['public/style.css', 'text/css; charset=utf-8']],
  ['/petrik-avatar.jpg', ['public/petrik-avatar.jpg', 'image/jpeg']],
  ['/petrik-logo.jpg', ['public/petrik-logo.jpg', 'image/jpeg']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/src/analysis.js', ['src/analysis.js', 'text/javascript; charset=utf-8']],
  ['/src/import.js', ['src/import.js', 'text/javascript; charset=utf-8']],
  ['/data/examples/demo-en.jsonl', ['data/examples/demo-en.jsonl', 'application/x-ndjson; charset=utf-8']],
  ['/data/examples/posts.jsonl', ['data/examples/posts.jsonl', 'application/x-ndjson; charset=utf-8']]
]);

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const server = createServer(async (request, response) => {
  const route = routes.get(request.url.split('?')[0]);
  if (!route || request.method !== 'GET') {
    response.writeHead(404).end();
    return;
  }
  try {
    const [path, contentType] = route;
    const body = await readFile(new URL(path, import.meta.url));
    response.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'"
    }).end(body);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
});
server.listen(port, host, () => console.log('http://' + host + ':' + server.address().port));
