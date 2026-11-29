import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { createApp } from '../server/index.mjs';
import { exampleFiles } from '../server/example.mjs';

test('浏览器中的共享创作流程', { timeout: 90000 }, async (t) => {
  // This process runs separately from the demo. It needs a configured status for the UI.
  process.env.MODEL_PROVIDER = 'api';
  process.env.MODEL_API_KEY = 'browser-test';
  const targets = [];
  const css = 'button.submit { background: #684794; border-radius: 16px; }';
  const model = async (_system, input) => {
    const request = JSON.parse(input);
    if (request.selectedElement) targets.push(request.selectedElement.tag);
    if (!request.plan)
      return { summary: '规划修改', steps: ['实现需求'], acceptance: ['检查预览'] };
    if (!request.files['src/App.tsx']) return { summary: '生成测试应用', files: exampleFiles };
    return {
      summary: '已修改按钮',
      files: { ...request.files, 'src/styles.css': request.files['src/styles.css'] + '\n' + css },
    };
  };
  const { app, db } = await createApp({ databasePath: ':memory:', staticClient: true, model });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch(
    executablePath
      ? { executablePath }
      : {
          channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome',
        },
  );
  try {
    await t.test('打开样例、记一笔、右键修改、对比版本并跨浏览器分享', async () => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
      await page.addInitScript(() =>
        Object.defineProperty(navigator, 'clipboard', { value: undefined }),
      );
      await page.goto(base);
      await page.getByRole('button', { name: /薄荷记账.*打开作品/ }).click();
      const frame = page.frameLocator('iframe');
      await frame.locator('#amount').fill('25.00');
      await frame.locator('#note').fill('演示午餐');
      const submit = frame.getByRole('button', { name: '添加记录' });
      const saved = page.waitForResponse(
        (r) => r.url().endsWith('/data') && r.request().method() === 'PUT' && r.ok(),
      );
      await submit.click();
      await saved;
      await submit.click({ button: 'right' });
      await page.getByRole('menuitem', { name: '让 Codex 修改此元素' }).click();
      const brief = page.getByRole('textbox', { name: '修改应用需求' });
      await brief.fill('改为紫色按钮并使用 16px 圆角');
      await brief.press('Enter');
      await page.getByText('已修改按钮', { exact: false }).first().waitFor();
      await t.waitFor(async () => {
        const style = await submit.evaluate((button) => {
          const computed = getComputedStyle(button);
          return [computed.borderRadius, computed.backgroundColor];
        });
        assert.deepEqual(style, ['16px', 'rgb(104, 71, 148)']);
        return true;
      });
      assert.deepEqual(targets, ['button', 'button']);
      await frame.getByText('演示午餐').waitFor();
      await page.getByRole('button', { name: '代码', exact: true }).click();
      await page.getByRole('button', { name: 'styles.css' }).click();
      await page.getByRole('button', { name: '版本对比' }).click();
      await page.locator('.diff-code .added').filter({ hasText: css }).waitFor();
      await page.getByRole('button', { name: '分享应用' }).click();
      const link = page.getByRole('textbox', { name: '分享链接' });
      await page.getByRole('button', { name: '复制分享链接' }).click();
      await page.getByText(/链接已选中/).waitFor();
      assert.ok(
        await link.evaluate(
          (el) =>
            document.activeElement === el &&
            el.selectionStart === 0 &&
            el.selectionEnd === el.value.length,
        ),
      );
      const visitor = await browser.newPage();
      await visitor.goto(await link.inputValue());
      await visitor.getByText('固定版本 v4').waitFor();
      await visitor.frameLocator('iframe').getByText('演示午餐').waitFor();
      await visitor.reload();
      await visitor.frameLocator('iframe').getByText('演示午餐').waitFor();
      await visitor.close();
      await page.close();
    });
    await t.test('首轮提交失败，刷新后在原项目重试', async () => {
      const page = await browser.newPage();
      await page.goto(base);
      const brief = '创建一个可以分类的任务清单，保留这个完整需求，刷新后继续生成。';
      const before = db.prepare('SELECT count(*) AS n FROM projects').get().n;
      await page.route(
        '**/api/projects/*/runs',
        (route) => route.fulfill({ status: 429, json: { error: '请稍后重试' } }),
        { times: 2 },
      );
      await page.getByRole('textbox', { name: '创作需求' }).fill(brief);
      await page.getByRole('button', { name: '开始生成应用' }).click();
      await page.getByRole('button', { name: '重试生成' }).waitFor();
      const url = page.url();
      const retry = page.waitForResponse((r) => r.url().endsWith('/runs') && r.status() === 429);
      await page.getByRole('button', { name: '重试生成' }).click();
      await retry;
      assert.equal(page.url(), url);
      await page.reload();
      const composer = page.getByRole('textbox', { name: '修改应用需求' });
      await page.waitForFunction(
        (text) => document.querySelector('[aria-label="修改应用需求"]')?.value === text,
        brief,
      );
      await composer.press('Enter');
      await page.frameLocator('iframe').locator('body button').first().waitFor();
      assert.equal(page.url(), url);
      assert.equal(db.prepare('SELECT count(*) AS n FROM projects').get().n, before + 1);
      assert.equal(
        db.prepare('SELECT prompt FROM runs WHERE project_id=?').get(url.split('/').pop()).prompt,
        brief,
      );
      await page.close();
    });
  } finally {
    await browser.close();
  }
});
