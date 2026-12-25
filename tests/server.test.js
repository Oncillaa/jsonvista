import { spawn } from 'node:child_process';
import { once } from 'node:events';
import readline from 'node:readline';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('local entry point serves only app assets through a loopback socket', { timeout: 5000 }, async t => {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const reader = readline.createInterface({ input: child.stdout });
  t.after(() => { reader.close(); child.kill(); });
  const url = await Promise.race([
    once(reader, 'line').then(([line]) => line.split(' ').at(-1)),
    once(child, 'exit').then(([code]) => { throw new Error(`Fixture exited with status ${code}`); }),
  ]);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /JsonVista/);
  const head = await fetch(url + 'src/app.js', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('x-content-type-options'), 'nosniff');
  assert.match(head.headers.get('content-type'), /text\/javascript/);
  assert.equal(await head.text(), '');
  assert.equal((await fetch(url + 'tests/core.test.js')).status, 404);
  assert.equal((await fetch(url + 'src/%2e%2e/LICENSE')).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
});
