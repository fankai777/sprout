import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { callModel } from '../server/model.mjs';

test('model adapter sends compatible requests and reports provider failures', async (t) => {
  let mode = 'ok';
  const received = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    received.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    if (mode === 'auth') {
      res.writeHead(401);
      res.end('{}');
      return;
    }
    if (mode === 'quota') {
      res.writeHead(429);
      res.end('{}');
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: mode === 'length' ? 'length' : 'stop',
            message: { content: mode === 'invalid' ? 'invalid json' : '{"summary":"ok"}' },
          },
        ],
      }),
    );
  });
  server.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const names = ['MODEL_API_KEY', 'MODEL_BASE_URL', 'MODEL_NAME'];
  const old = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  process.env.MODEL_API_KEY = 'local-test-token';
  process.env.MODEL_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  process.env.MODEL_NAME = 'test-model';
  t.after(async () => {
    for (const n of names)
      if (old[n] === undefined) delete process.env[n];
      else process.env[n] = old[n];
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const controller = new AbortController();
  assert.deepEqual(await callModel('system', 'user', controller.signal), { summary: 'ok' });
  assert.equal(received[0].url, '/v1/chat/completions');
  assert.equal(received[0].auth, 'Bearer local-test-token');
  assert.equal(received[0].body.model, 'test-model');
  mode = 'auth';
  await assert.rejects(() => callModel('s', 'u', controller.signal), /鉴权/);
  mode = 'quota';
  await assert.rejects(() => callModel('s', 'u', controller.signal), /限流/);
  mode = 'length';
  await assert.rejects(() => callModel('s', 'u', controller.signal), /长度/);
  mode = 'invalid';
  await assert.rejects(() => callModel('s', 'u', controller.signal), /JSON/);
});
