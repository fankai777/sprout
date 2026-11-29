import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.mjs';
import { normalizeSelection } from '../server/selection.mjs';
import { exampleFiles } from '../server/example.mjs';

const selection = {
  versionId: 'version-1',
  tag: 'button',
  selector: 'button.add',
  text: '添加任务',
  label: '',
  classes: 'add',
  section: '我的任务',
  styles: { backgroundColor: 'rgb(70, 117, 75)', color: 'rgb(255, 255, 255)' },
};

test('element context rejects stale versions and limits untrusted DOM data', () => {
  assert.throws(() => normalizeSelection(selection, 'version-2'), { status: 409 });
  assert.throws(() => normalizeSelection({ ...selection, text: 'x'.repeat(201) }, 'version-1'), {
    status: 400,
  });
  assert.throws(() => normalizeSelection([], 'version-1'), { status: 400 });
  const clean = normalizeSelection(
    {
      ...selection,
      inputValue: 'private',
      html: '<script>bad()</script>',
      styles: { ...selection.styles, unknown: 'bad' },
    },
    'version-1',
  );
  assert.equal(clean.inputValue, undefined);
  assert.equal(clean.html, undefined);
  assert.equal(clean.styles.unknown, undefined);
});

test('selected element reaches both model stages, persists, and rejects stale retries', async (t) => {
  const captured = [];
  const model = async (system, user) => {
    if (system.includes('产品顾问')) return { suggestions: [] };
    captured.push(JSON.parse(user));
    return system.includes('产品规划')
      ? { title: 'test', summary: '调整按钮', steps: ['修改样式'], acceptance: ['按钮仍可用'] }
      : { summary: '修改完成', files: exampleFiles };
  };
  const { app, db } = await createApp({ databasePath: ':memory:', model });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const req = async (path, body) => {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  };
  const {
    data: { id },
  } = await req('/projects', { title: 'Selection test', example: true });
  const project = (await req('/projects/' + id)).data;
  const context = { ...selection, versionId: project.current_version, inputValue: 'private' };
  const result = await req(`/projects/${id}/runs`, {
    prompt: '将按钮改成蓝色',
    selection: context,
  });
  assert.equal(result.status, 202);
  let next;
  for (let i = 0; i < 100; i++) {
    next = (await req('/projects/' + id)).data;
    if (next.runs[0].status === 'completed') break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(next.runs[0].status, 'completed');
  assert.equal(captured.length, 2);
  assert.equal(captured[0].selectedElement.selector, 'button.add');
  assert.equal(captured[1].selectedElement.selector, 'button.add');
  assert.equal(captured[1].selectedElement.inputValue, undefined);
  assert.equal(JSON.parse(next.runs[0].selection).versionId, project.current_version);
  assert.ok(next.messages.some((m) => m.content.includes('修改选中元素：添加任务')));
  assert.equal(
    (await req(`/projects/${id}/runs`, { prompt: '再次修改', selection: context })).status,
    409,
  );
});
