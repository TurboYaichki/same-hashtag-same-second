import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('a fresh demo server serves the page, modules and synthetic input', { timeout: 15000 }, async t => {
  const entrypoint = fileURLToPath(new URL('../server.js', import.meta.url));
  const server = spawn(process.execPath, [entrypoint], {
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const output = createInterface({ input: server.stdout });
  t.after(async () => {
    output.close();
    if (server.exitCode === null && server.signalCode === null && server.pid) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
  });

  const startup = { signal: AbortSignal.timeout(7000) };
  const [address] = await Promise.race([
    once(output, 'line', startup),
    once(server, 'exit', startup).then(([code]) => {
      throw new Error('Demo server exited before it started: ' + code);
    })
  ]);
  const local = new URL(address);
  assert.equal(local.hostname, '127.0.0.1');
  assert.ok(Number(local.port) > 0);

  const assets = [
    ['/', 'text/html', /<html lang="en">[\s\S]*<title>Pэtrik<\/title>[\s\S]*id="avatar-toggle"[\s\S]*id="demo"/],
    ['/style.css', 'text/css', /\.graph-panel|#graph/],
    ['/app.js', 'text/javascript', /fetch\('\/data\/examples\/demo-en\.jsonl'\)/],
    ['/src/analysis.js', 'text/javascript', /export function analyze/],
    ['/src/import.js', 'text/javascript', /export function readPosts/],
    ['/data/examples/demo-en.jsonl', 'application/x-ndjson', /"channel_id":"Northside Today"/]
  ];
  await Promise.all(assets.map(async ([path, type, marker]) => {
    const response = await fetch(new URL(path, local), { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type')?.split(';')[0], type, path);
    assert.match(await response.text(), marker, path);
  }));
  for (const path of ['/petrik-avatar.jpg', '/petrik-logo.jpg']) {
    const image = await fetch(new URL(path, local), { signal: AbortSignal.timeout(5000) });
    assert.equal(image.status, 200, path);
    assert.equal(image.headers.get('content-type'), 'image/jpeg', path);
    const bytes = new Uint8Array(await image.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xff, 0xd8, 0xff], path);
  }
});
