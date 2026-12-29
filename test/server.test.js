import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

test('npm start entry point serves on 127.0.0.1 and stops cleanly', { timeout: 10_000 }, async (t) => {
  const child = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => child.kill('SIGKILL'));

  let url;
  for await (const line of createInterface({ input: child.stdout })) {
    url = JSON.parse(line).msg.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url) break;
  }
  assert.equal((await fetch(`${url}/health`)).status, 200);

  child.stdout.resume();
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  assert.deepEqual(await exited, [0, null]);
});
