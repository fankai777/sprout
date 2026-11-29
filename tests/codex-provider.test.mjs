import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/index.mjs';
import { callCodex } from '../server/codex-provider.mjs';
import { modelConfig } from '../server/model.mjs';

test('subscription provider does not require an API key and refuses production/nonlocal binding', async () => {
  const oldProvider = process.env.MODEL_PROVIDER;
  const oldHost = process.env.HOST;
  try {
    process.env.MODEL_PROVIDER = 'codex';
    process.env.HOST = '127.0.0.1';
    assert.equal(modelConfig().provider, 'codex');
    assert.equal(modelConfig().configured, true);
    await assert.rejects(
      () => createApp({ production: true, databasePath: ':memory:' }),
      /仅用于本机/,
    );
    process.env.HOST = '0.0.0.0';
    await assert.rejects(() => createApp({ databasePath: ':memory:' }), /仅用于本机/);
  } finally {
    if (oldProvider === undefined) delete process.env.MODEL_PROVIDER;
    else process.env.MODEL_PROVIDER = oldProvider;
    if (oldHost === undefined) delete process.env.HOST;
    else process.env.HOST = oldHost;
  }
});

test('cancelled requests never launch the paid CLI call', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => callCodex('check', 'check', controller.signal), {
    name: 'AbortError',
  });
});

test('LAN creation checks the peer subnet for application prompts', async (t) => {
  const previous = process.env.MODEL_PROVIDER;
  process.env.MODEL_PROVIDER = 'codex';
  t.after(() => {
    if (previous === undefined) delete process.env.MODEL_PROVIDER;
    else process.env.MODEL_PROVIDER = previous;
  });
  const { app, db } = await createApp({
    databasePath: ':memory:',
    lanInterfaces: [{ address: '192.168.1.15', cidr: '192.168.1.15/24' }],
  });
  let peer = '192.168.1.35';
  const server = createServer((request, response) => {
    Object.defineProperties(request.socket, {
      remoteAddress: { configurable: true, value: peer },
      localAddress: { configurable: true, value: '192.168.1.15' },
    });
    app(request, response);
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const api = (path, body) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '192.168.1.35' },
      body: body ? JSON.stringify(body) : undefined,
    });
  const p = await (await api('/projects', { title: 'LAN demo' })).json();
  assert.equal((await (await api('/status')).json()).configured, true);
  // Empty prompts reach normal validation without consuming subscription quota.
  assert.equal((await api('/projects/' + p.id + '/runs', {})).status, 400);
  peer = '192.168.2.35';
  assert.equal((await (await api('/status')).json()).configured, false);
  assert.equal((await api('/projects/' + p.id + '/runs', {})).status, 403);
});
