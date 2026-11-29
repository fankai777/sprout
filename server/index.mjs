import express from 'express';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { openDatabase, id, now, transaction, addMessage, addVersion, getChecks } from './db.mjs';
import { createRunner } from './runner.mjs';
import { readAdvice } from './advisor.mjs';
import { modelConfig } from './model.mjs';
import { normalizeSelection } from './selection.mjs';
import { compileProject } from './compiler.mjs';
import { exampleFiles } from './example.mjs';
import { ensureMintSample, mintProjectId } from './mint-sample.mjs';
import { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';

export async function createApp({
  databasePath,
  model,
  production = false,
  staticClient = production,
  lanInterfaces = [],
} = {}) {
  if (
    process.env.MODEL_PROVIDER === 'codex' &&
    (production || !['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1'))
  ) {
    throw new Error(
      '订阅接入仅用于本机开发。公网部署请切换 MODEL_PROVIDER=api 并配置服务端 API Key。',
    );
  }
  const subnets = new Map(
    lanInterfaces.map(({ address, cidr }) => {
      const subnet = new BlockList();
      subnet.addSubnet(address, Number(cidr.split('/')[1]), 'ipv4');
      return [address, subnet];
    }),
  );
  const canCreate = (req) =>
    !production &&
    (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      subnets.get(req.socket.localAddress)?.check(req.socket.remoteAddress, 'ipv4') === true);
  const db = openDatabase(databasePath);
  const runner = createRunner(db, model);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
  app.use('/api/projects/:id/data', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '300kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      try {
        if (new URL(req.headers.origin).host !== req.headers.host)
          return res.status(403).json({ error: '不允许跨站请求。' });
      } catch {
        return res.status(403).json({ error: '无效的请求来源。' });
      }
    }
    next();
  });
  const buckets = new Map();
  function rateLimit(req, res, next) {
    const key = req.ip || 'unknown',
      time = Date.now();
    if (buckets.size > 10000) for (const [k, v] of buckets) if (v.until < time) buckets.delete(k);
    let bucket = buckets.get(key);
    if (!bucket || bucket.until < time) {
      bucket = { count: 0, until: time + 600000 };
      buckets.set(key, bucket);
    }
    if (++bucket.count > 40) return res.status(429).json({ error: '操作过于频繁，请稍后再试。' });
    next();
  }
  // Keep existing foreign keys and project IDs while serving one workspace to all visitors.
  const workspace = { id: 'sprout-demo', email: null };
  app.use('/api', (req, res, next) => {
    req.user = workspace;
    next();
  });
  app.get('/api/status', (req, res) => {
    const config = modelConfig();
    res.json({
      ...config,
      configured: config.configured && (config.provider !== 'codex' || canCreate(req)),
      user: workspace,
    });
  });
  app.get('/api/shared/:token', (req, res) => {
    const pub = db
      .prepare(
        'SELECT p.title,v.id,v.project_id,v.number,v.html,v.summary,v.source FROM publications s JOIN versions v ON v.id=s.version_id JOIN projects p ON p.id=s.project_id WHERE s.token=?',
      )
      .get(req.params.token);
    if (!pub) return res.status(404).json({ error: '分享不存在或已撤销。' });
    res.json(pub);
  });
  const owned = (req, res, next) => {
    const project = db
      .prepare('SELECT * FROM projects WHERE id=? AND user_id=?')
      .get(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ error: '项目不存在或无权访问。' });
    req.project = project;
    next();
  };
  const activeRun = (project) =>
    db
      .prepare("SELECT id FROM runs WHERE project_id=? AND status IN ('queued','running')")
      .get(project);
  app.get('/api/projects', (req, res) =>
    res.json(
      db
        .prepare(
          'SELECT p.*, (SELECT COUNT(*) FROM versions v WHERE v.project_id=p.id) AS version_count FROM projects p WHERE user_id=? ORDER BY updated_at DESC',
        )
        .all(req.user.id),
    ),
  );
  app.post('/api/projects', rateLimit, async (req, res) => {
    const count = db
      .prepare('SELECT COUNT(*) AS n FROM projects WHERE user_id=?')
      .get(req.user.id).n;
    if (count >= 50) return res.status(400).json({ error: '共享空间最多保存 50 个项目。' });
    const title =
      typeof req.body.title === 'string' ? req.body.title.trim().slice(0, 60) : '未命名应用';
    const project = id();
    db.prepare(
      'INSERT INTO projects(id,user_id,title,current_version,created_at,updated_at,initial_prompt) VALUES (?,?,?,?,?,?,?)',
    ).run(
      project,
      req.user.id,
      title || '未命名应用',
      null,
      now(),
      now(),
      typeof req.body.prompt === 'string' ? req.body.prompt.trim().slice(0, 8000) : null,
    );
    if (req.body.example === true) {
      const html = await compileProject(exampleFiles);
      addVersion(
        db,
        project,
        exampleFiles,
        html,
        'Daylight 任务管理器：添加、完成、筛选与共享保存。',
        'example',
      );
      addMessage(
        db,
        project,
        'assistant',
        '这是一个预置示例项目，用于体验预览、版本与分享功能，并非本次 AI 生成。配置模型后，可以通过对话继续修改。',
      );
    }
    res.status(201).json({ id: project });
  });
  app.use('/api/projects/:projectId', owned);
  db.exec(
    'CREATE TABLE IF NOT EXISTS preview_data(project_id TEXT PRIMARY KEY REFERENCES projects(id), revision INTEGER NOT NULL, payload TEXT NOT NULL)',
  );
  app.get('/api/projects/:projectId/data', (req, res) => {
    const row = db
      .prepare('SELECT revision,payload FROM preview_data WHERE project_id=?')
      .get(req.project.id);
    res.json(
      row
        ? { revision: row.revision, values: JSON.parse(row.payload) }
        : { revision: 0, values: {} },
    );
  });
  app.put('/api/projects/:projectId/data', (req, res) => {
    const { revision, values } = req.body || {};
    if (
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.values(values).some((v) => typeof v !== 'string')
    )
      return res.status(400).json({ error: '预览数据格式无效。' });
    const payload = JSON.stringify(values);
    if (payload.length > 500000) return res.status(413).json({ error: '预览数据超出容量。' });
    const changed =
      revision === 0
        ? db
            .prepare('INSERT OR IGNORE INTO preview_data VALUES (?,1,?)')
            .run(req.project.id, payload)
        : db
            .prepare(
              'UPDATE preview_data SET revision=revision+1,payload=? WHERE project_id=? AND revision=?',
            )
            .run(payload, req.project.id, revision);
    if (!changed.changes)
      return res.status(409).json({ error: '其他访客已更新数据，请重新载入预览。' });
    res.json({ revision: revision + 1 });
  });
  app.get('/api/projects/:projectId', (req, res) => {
    const project = req.project;
    const messages = db
      .prepare('SELECT * FROM messages WHERE project_id=? ORDER BY created_at')
      .all(project.id);
    const versions = db
      .prepare(
        'SELECT id,number,summary,source,created_at FROM versions WHERE project_id=? ORDER BY number DESC',
      )
      .all(project.id);
    const runs = db
      .prepare('SELECT * FROM runs WHERE project_id=? ORDER BY created_at DESC LIMIT 8')
      .all(project.id)
      .map((run) => ({
        ...run,
        plan: run.plan ? JSON.parse(run.plan) : null,
        events: db.prepare('SELECT * FROM events WHERE run_id=? ORDER BY seq').all(run.id),
      }));
    const publications = db
      .prepare('SELECT token,version_id FROM publications WHERE project_id=?')
      .all(project.id);
    res.json({
      ...project,
      messages,
      versions,
      runs,
      publications,
      advice: readAdvice(db, project.current_version),
    });
  });
  app.patch('/api/projects/:projectId', (req, res) => {
    if (typeof req.body.title !== 'string' || !req.body.title.trim())
      return res.status(400).json({ error: '项目名称不能为空。' });
    db.prepare('UPDATE projects SET title=?,updated_at=? WHERE id=?').run(
      req.body.title.trim().slice(0, 60),
      now(),
      req.project.id,
    );
    res.json({ ok: true });
  });
  app.get('/api/projects/:projectId/versions/:versionId', (req, res) => {
    const version = db
      .prepare('SELECT * FROM versions WHERE id=? AND project_id=?')
      .get(req.params.versionId, req.project.id);
    if (!version) return res.status(404).json({ error: '版本不存在。' });
    res.json({ ...version, files: JSON.parse(version.files), checks: getChecks(db, version.id) });
  });
  app.patch('/api/projects/:projectId/versions/:versionId/checks/:position', (req, res) => {
    const version = db
      .prepare('SELECT id FROM versions WHERE id=? AND project_id=?')
      .get(req.params.versionId, req.project.id);
    if (!version) return res.status(404).json({ error: '版本不存在。' });
    if (!/^\d+$/.test(req.params.position) || typeof req.body.passed !== 'boolean')
      return res.status(400).json({ error: '请提供有效的验收项和通过状态。' });
    const result = db
      .prepare('UPDATE version_checks SET passed=?,updated_at=? WHERE version_id=? AND position=?')
      .run(Number(req.body.passed), now(), version.id, Number(req.params.position));
    if (!result.changes) return res.status(404).json({ error: '验收项不存在。' });
    res.json({ checks: getChecks(db, version.id) });
  });
  function requireModel(req, res, next) {
    if (process.env.MODEL_PROVIDER === 'codex' && !canCreate(req)) {
      return res.status(403).json({ error: '请通过本机或已启用的局域网地址使用 Codex。' });
    }
    if (!modelConfig().configured && !model)
      return res.status(503).json({ error: '请先在 .env 配置模型 API Key 并重启服务。' });
    next();
  }
  app.post('/api/projects/:projectId/advice', rateLimit, requireModel, (req, res) => {
    if (!req.project.current_version || req.body.versionId !== req.project.current_version)
      return res.status(409).json({ error: '应用版本已更新，请查看最新版本的建议。' });
    runner.queueAdvice(req.project.current_version, req.body.retry === true);
    res.json(readAdvice(db, req.project.current_version));
  });
  app.post('/api/projects/:projectId/runs', rateLimit, requireModel, (req, res) => {
    let prompt = req.body.prompt;
    if (req.body.adviceVersion !== undefined) {
      if (!req.project.current_version || req.body.adviceVersion !== req.project.current_version)
        return res.status(409).json({ error: '应用版本已更新，请查看最新版本的建议。' });
      const advice = readAdvice(db, req.project.current_version);
      const index = req.body.suggestionIndex;
      const suggestion =
        Number.isInteger(index) && advice?.status === 'ready' && advice.suggestions[index];
      if (!suggestion) return res.status(400).json({ error: '请选择此版本的有效建议。' });
      prompt = `采纳产品顾问建议「${suggestion.title}」\n${suggestion.prompt}`;
    }
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000)
      return res.status(400).json({ error: '请输入 1–8000 字的需求。' });
    if (activeRun(req.project.id))
      return res.status(409).json({ error: '该项目已有任务执行中，请等待或取消。' });
    const count = db
      .prepare(
        'SELECT COUNT(*) AS n FROM runs r JOIN projects p ON p.id=r.project_id WHERE p.user_id=? AND r.created_at>?',
      )
      .get(req.user.id, new Date(Date.now() - 86400000).toISOString()).n;
    if (count >= Number(process.env.DAILY_RUN_LIMIT || 30))
      return res.status(429).json({ error: '已达到过去 24 小时的生成额度。' });
    let selection;
    try {
      selection = normalizeSelection(req.body.selection, req.project.current_version);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    const run = runner.enqueue(
      req.project.id,
      prompt.trim(),
      req.project.current_version,
      selection,
    );
    res.status(202).json({ id: run });
  });
  app.post('/api/projects/:projectId/cancel', (req, res) => {
    const run = activeRun(req.project.id);
    if (run) runner.cancel(run.id);
    res.json({ ok: true });
  });
  app.post('/api/projects/:projectId/restore', (req, res) => {
    if (activeRun(req.project.id))
      return res.status(409).json({ error: '请先等待当前任务完成或取消任务。' });
    const version = db
      .prepare('SELECT * FROM versions WHERE id=? AND project_id=?')
      .get(req.body.versionId, req.project.id);
    if (!version) return res.status(404).json({ error: '版本不存在。' });
    const next = addVersion(
      db,
      req.project.id,
      JSON.parse(version.files),
      version.html,
      `从 v${version.number} 恢复：${version.summary}`,
      'restore',
      getChecks(db, version.id).map((item) => item.label),
    );
    addMessage(
      db,
      req.project.id,
      'assistant',
      `已恢复 v${version.number} 的代码并创建新版本。历史版本和共享工作区里的业务数据均保留。`,
    );
    res.json({ id: next });
  });
  app.post('/api/projects/:projectId/share', (req, res) => {
    const version = db
      .prepare('SELECT id FROM versions WHERE id=? AND project_id=?')
      .get(req.body.versionId, req.project.id);
    if (!version) return res.status(404).json({ error: '请先选择一个可用版本。' });
    const previous = db
      .prepare('SELECT token FROM publications WHERE project_id=? AND version_id=?')
      .get(req.project.id, version.id);
    const token = previous?.token || randomBytes(18).toString('base64url');
    if (!previous)
      db.prepare('INSERT INTO publications VALUES(?,?,?,?)').run(
        token,
        req.project.id,
        version.id,
        now(),
      );
    res.json({ token, path: `/s/${token}` });
  });
  app.delete('/api/projects/:projectId/share/:token', (req, res) => {
    db.prepare('DELETE FROM publications WHERE project_id=? AND token=?').run(
      req.project.id,
      req.params.token,
    );
    res.json({ ok: true });
  });
  app.get('/api/projects/:projectId/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    let cursor = 0;
    let lastAdvice = '';
    const send = () => {
      const events = db
        .prepare(
          'SELECT e.* FROM events e JOIN runs r ON r.id=e.run_id WHERE r.project_id=? AND e.seq>? ORDER BY e.seq',
        )
        .all(req.project.id, cursor);
      const advice = db
        .prepare(
          'SELECT p.current_version, a.status FROM projects p LEFT JOIN version_advice a ON a.version_id=p.current_version WHERE p.id=?',
        )
        .get(req.project.id);
      const key = [advice.current_version, advice.status].join('/');
      if (events.length || key !== lastAdvice) {
        lastAdvice = key;
        if (events.length) cursor = events.at(-1).seq;
        res.write(`data: ${JSON.stringify({ seq: cursor })}\n\n`);
      } else res.write(': heartbeat\n\n');
    };
    send();
    const timer = setInterval(send, 1500);
    req.on('close', () => clearInterval(timer));
  });
  transaction(db, () => {
    db.prepare('INSERT OR IGNORE INTO users VALUES (?,NULL,NULL,?)').run(workspace.id, now());
    db.prepare('UPDATE projects SET user_id=? WHERE user_id<>?').run(workspace.id, workspace.id);
  });
  await ensureMintSample(db, workspace.id);
  app.get('/api/works', (req, res) => {
    res.json(
      db
        .prepare(
          `
      SELECT p.id,p.title,p.updated_at,'app' kind,(p.id=?) featured,
        (SELECT count(*) FROM versions WHERE project_id=p.id) version_count FROM projects p
      ORDER BY updated_at DESC
    `,
        )
        .all(mintProjectId),
    );
  });
  app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在。' }));
  app.get(['/effects', '/effects/{*path}', '/xiangsu', '/xiangsu/{*path}'], (req, res) =>
    res.redirect('/works'),
  );
  if (staticClient) {
    app.use(express.static(resolve('dist')));
    app.get('/{*path}', (req, res) => res.sendFile(resolve('dist/index.html')));
  }
  app.use((error, req, res, next) => {
    console.error(error.message);
    if (res.headersSent) return next(error);
    res
      .status(error.status || 500)
      .json({ error: error.status === 413 ? '请求内容过大。' : '服务处理失败，请重试。' });
  });
  runner.pump();
  return { app, db, runner };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const production = process.argv.includes('--production');
  const lan = process.argv.includes('--lan');
  const lanInterfaces = lan
    ? Object.values(networkInterfaces())
        .flat()
        .filter(
          (address) =>
            address &&
            !address.internal &&
            address.family === 'IPv4' &&
            /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address.address),
        )
    : [];
  if (lan && !lanInterfaces.length) throw Error('没有可用的局域网 IPv4 地址。');
  const { app } = await createApp({ production, staticClient: production || lan, lanInterfaces });
  if (!production && !lan) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  const port = Number(process.env.PORT) || 3000;
  const hosts = lan
    ? ['127.0.0.1', ...new Set(lanInterfaces.map((i) => i.address))]
    : [process.env.HOST || '127.0.0.1'];
  for (const host of hosts) {
    app.listen(port, host, () => console.log(`Sprout running at http://${host}:${port}`));
  }
}
