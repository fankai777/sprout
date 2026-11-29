import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.mjs';
import { compileProject, validateFiles } from '../server/compiler.mjs';
import { exampleFiles } from '../server/example.mjs';
import { parseJSON } from '../server/model.mjs';

test('compiler creates standalone HTML and rejects filesystem/package escapes', async () => {
  const html = await compileProject(exampleFiles);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /SPROUT_DATA/);
  assert.ok(html.length > 10000);
  assert.throws(() => validateFiles({ '../secret.ts': 'x' }), /路径/);
  await assert.rejects(
    () =>
      compileProject({
        'src/App.tsx':
          "import fs from 'node:fs'; export default ()=>fs.readFileSync('/etc/passwd')",
      }),
    /仅支持/,
  );
  await assert.rejects(
    () =>
      compileProject({ 'src/App.tsx': "import data from '../../.env';export default ()=>data" }),
    /不存在/,
  );
  assert.throws(() => parseJSON('not json'), /JSON/);
  assert.deepEqual(parseJSON('```json\n{"ok":true}\n```'), { ok: true });
});

test('real HTTP flows: shared workspace, generation repair, persistence, versions, sharing, cancellation', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sprout-test-'));
  const databasePath = join(dir, 'test.sqlite');
  let builderCalls = 0;
  let scenario = 'repair';
  const plan = {
    title: '测试任务板',
    summary: '实现任务管理',
    steps: ['生成界面', '检查构建'],
    acceptance: ['可以添加任务'],
  };
  const model = async (system, user, signal) => {
    if (system.includes('产品顾问')) return { suggestions: [] };
    if (scenario === 'failure') throw new Error('测试模型服务不可用');
    if (scenario === 'wait')
      await new Promise((resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }),
      );
    if (system.includes('产品规划')) return plan;
    builderCalls++;
    if (scenario === 'repair' && builderCalls === 1)
      return { files: { 'src/App.tsx': 'invalid typescript !!!' } };
    return { summary: '任务管理器已更新', files: exampleFiles };
  };
  let instance = await createApp({ databasePath, model });
  let server = instance.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  let base = `http://127.0.0.1:${server.address().port}/api`;
  const request = async (path, { cookie, body, method } = {}) => {
    const response = await fetch(base + path, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
  };
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    instance.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const cookie = 'sprout_session=deadbeef';
  const created = await request('/projects', { cookie, body: { title: 'My app', example: true } });
  assert.equal(created.status, 201);
  const pid = created.data.id;
  const path = '/projects/' + pid;
  assert.equal((await request(path, { cookie })).status, 200);
  assert.equal((await request(path)).status, 200);
  let project = (await request(path, { cookie })).data;
  assert.equal(project.versions.length, 1);
  const v1 = project.current_version;
  const generation = await request(path + '/runs', { cookie, body: { prompt: '添加任务管理' } });
  assert.equal(generation.status, 202);
  async function waitRun() {
    for (let i = 0; i < 150; i++) {
      const p = (await request(path, { cookie })).data;
      if (!['running', 'queued'].includes(p.runs[0]?.status)) return p;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('run timed out');
  }
  project = await waitRun();
  assert.equal(project.runs[0].status, 'completed');
  assert.equal(project.versions.length, 2);
  assert.equal(builderCalls, 2);
  assert.ok(project.runs[0].events.some((e) => e.kind === 'repairing'));
  const v2 = project.current_version;
  const share = await request(path + '/share', { cookie, body: { versionId: v2 } });
  assert.equal(share.status, 200);
  const publicApp = await request('/shared/' + share.data.token);
  assert.equal(publicApp.status, 200);
  assert.equal(publicApp.data.id, v2);
  assert.equal(publicApp.data.messages, undefined);
  assert.equal((await request(path + '/restore', { cookie, body: { versionId: v1 } })).status, 200);
  project = (await request(path, { cookie })).data;
  assert.equal(project.versions.length, 3);
  assert.notEqual(project.current_version, v1);
  assert.equal((await request('/shared/' + share.data.token)).data.id, v2);
  scenario = 'failure';
  await request(path + '/runs', { cookie, body: { prompt: '失败测试' } });
  project = await waitRun();
  assert.equal(project.runs[0].status, 'failed');
  assert.equal(project.versions.length, 3);
  scenario = 'wait';
  await request(path + '/runs', { cookie, body: { prompt: '取消测试' } });
  assert.equal(
    (await request(path + '/runs', { cookie, body: { prompt: '重复任务' } })).status,
    409,
  );
  await request(path + '/cancel', { cookie, body: {} });
  project = await waitRun();
  assert.equal(project.runs[0].status, 'cancelled');
  const values = { tasks: '["shared"]' };
  assert.equal(
    (await request(path + '/data', { method: 'PUT', body: { revision: 0, values } })).status,
    200,
  );
  assert.equal(
    (await request(path + '/data', { method: 'PUT', cookie, body: { revision: 0, values: {} } }))
      .status,
    409,
  );
  assert.deepEqual((await request(path + '/data', { cookie })).data.values, values);
  await request(path + '/share/' + share.data.token, { cookie, method: 'DELETE' });
  assert.equal((await request('/shared/' + share.data.token)).status, 404);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  instance.db.prepare('INSERT INTO users VALUES (?,?,?,?)').run('legacy-user', null, null, 'old');
  instance.db.prepare('UPDATE projects SET user_id=? WHERE id=?').run('legacy-user', pid);
  instance.db.close();
  instance = await createApp({ databasePath, model });
  server = instance.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  project = (await request(path, { cookie })).data;
  assert.equal(project.versions.length, 3);
  assert.equal(project.id, pid);
  assert.deepEqual((await request(path + '/data')).data.values, values);
  assert.ok((await request('/works')).data.some((p) => p.kind === 'app' && p.id === pid));
});
