import { id, now, addMessage, addVersion } from './db.mjs';
import { callModel, modelConfig, PLANNER_PROMPT, BUILDER_PROMPT } from './model.mjs';
import { compileProject, validateFiles } from './compiler.mjs';
import { reviewVersion } from './advisor.mjs';

export function createRunner(db, model = callModel) {
  const controllers = new Map();
  let active = 0;
  let reviewing = false;
  db.exec("UPDATE version_advice SET status='queued' WHERE status='running'");
  db.prepare(
    "UPDATE runs SET status='failed',error='服务重启中断了任务，请重试。',updated_at=? WHERE status='running'",
  ).run(now());
  function event(run, kind, message) {
    db.prepare('INSERT INTO events(run_id,kind,message,created_at) VALUES(?,?,?,?)').run(
      run,
      kind,
      message,
      now(),
    );
  }
  function setPhase(run, phase) {
    db.prepare('UPDATE runs SET phase=?,updated_at=? WHERE id=?').run(phase, now(), run);
  }
  async function execute(run) {
    const controller = new AbortController();
    controllers.set(run.id, controller);
    const signal = controller.signal;
    const selectedElement = run.selection ? JSON.parse(run.selection) : null;
    try {
      setPhase(run.id, 'planning');
      event(run.id, 'planning', '产品规划师正在整理需求与验收条件');
      const previous = run.base_version
        ? db.prepare('SELECT files,summary FROM versions WHERE id=?').get(run.base_version)
        : null;
      const history = db
        .prepare(
          'SELECT role,content FROM messages WHERE project_id=? ORDER BY created_at DESC LIMIT 6',
        )
        .all(run.project_id)
        .reverse();
      const plan = await model(
        PLANNER_PROMPT,
        JSON.stringify({
          request: run.prompt,
          currentSummary: previous?.summary,
          recentMessages: history,
          selectedElement,
        }),
        signal,
        'planner',
      );
      signal.throwIfAborted();
      if (
        typeof plan.summary !== 'string' ||
        !Array.isArray(plan.steps) ||
        !Array.isArray(plan.acceptance)
      )
        throw new Error('模型返回的计划格式不完整，请重试。');
      db.prepare('UPDATE runs SET plan=? WHERE id=?').run(JSON.stringify(plan), run.id);
      event(run.id, 'plan', plan.summary);
      setPhase(run.id, 'building');
      event(run.id, 'building', '前端开发正在编写应用文件');
      let output = await model(
        BUILDER_PROMPT,
        JSON.stringify({
          request: run.prompt,
          plan,
          files: previous ? JSON.parse(previous.files) : {},
          selectedElement,
        }),
        signal,
        'builder',
      );
      let html;
      for (let attempt = 0; attempt < 3; attempt++) {
        signal.throwIfAborted();
        try {
          setPhase(run.id, 'validating');
          const files = validateFiles(output.files);
          event(run.id, 'validating', `Validator 正在编译 ${Object.keys(files).length} 个文件`);
          html = await compileProject(files);
          break;
        } catch (error) {
          if (attempt === 2)
            throw new Error(`自动修复后仍未通过编译：${error.message.slice(0, 1500)}`);
          setPhase(run.id, 'repairing');
          event(run.id, 'repairing', `编译未通过，开始第 ${attempt + 1}/2 次修复`);
          output = await model(
            BUILDER_PROMPT,
            JSON.stringify({
              request: run.prompt,
              plan,
              files: output.files,
              compilerError: error.message.slice(0, 6000),
              selectedElement,
            }),
            signal,
            'builder',
          );
        }
      }
      signal.throwIfAborted();
      const summary =
        typeof output.summary === 'string' ? output.summary.slice(0, 1200) : plan.summary;
      const versionId = addVersion(
        db,
        run.project_id,
        output.files,
        html,
        summary,
        'ai',
        plan.acceptance,
      );
      queueAdvice(versionId);
      if (!previous && typeof plan.title === 'string')
        db.prepare('UPDATE projects SET title=? WHERE id=?').run(
          plan.title.slice(0, 60),
          run.project_id,
        );
      db.prepare(
        "UPDATE runs SET status='completed',phase='completed',updated_at=? WHERE id=?",
      ).run(now(), run.id);
      addMessage(
        db,
        run.project_id,
        'assistant',
        `${summary}\n\n编译检查已通过。请在预览中检查功能和数据操作。`,
      );
      event(run.id, 'completed', '新版本已保存，编译通过。功能仍需在预览中验收。');
    } catch (error) {
      const cancelled = signal.aborted;
      const message = cancelled
        ? '任务已取消，已保存的版本不受影响。'
        : error.name === 'TimeoutError'
          ? '模型响应超时，请重试或缩小需求。'
          : error.message;
      db.prepare('UPDATE runs SET status=?,error=?,updated_at=? WHERE id=?').run(
        cancelled ? 'cancelled' : 'failed',
        message,
        now(),
        run.id,
      );
      event(run.id, cancelled ? 'cancelled' : 'failed', message);
    } finally {
      controllers.delete(run.id);
      active--;
      queueMicrotask(pump);
    }
  }
  function queueAdvice(versionId, retry = false) {
    db.prepare("INSERT OR IGNORE INTO version_advice(version_id,status) VALUES(?,'queued')").run(
      versionId,
    );
    if (retry)
      db.prepare(
        "UPDATE version_advice SET status='queued',error=NULL WHERE version_id=? AND status='failed'",
      ).run(versionId);
    queueMicrotask(pump);
  }
  function pump() {
    while (active < 2) {
      const run = db
        .prepare("SELECT * FROM runs WHERE status='queued' ORDER BY created_at LIMIT 1")
        .get();
      if (!run) {
        if (reviewing) break;
        const next = db
          .prepare(
            "SELECT version_id FROM version_advice WHERE status='queued' ORDER BY rowid LIMIT 1",
          )
          .get();
        if (!next) break;
        db.prepare("UPDATE version_advice SET status='running' WHERE version_id=?").run(
          next.version_id,
        );
        active++;
        reviewing = true;
        void reviewVersion(db, next.version_id, model).finally(() => {
          active--;
          reviewing = false;
          queueMicrotask(pump);
        });
        break;
      }
      db.prepare("UPDATE runs SET status='running',updated_at=? WHERE id=?").run(now(), run.id);
      active++;
      void execute(run);
    }
  }
  return {
    queueAdvice,
    enqueue(project, prompt, base, selection = null) {
      const runId = id();
      db.prepare(
        'INSERT INTO runs(id,project_id,prompt,status,phase,plan,error,base_version,created_at,updated_at,selection,model_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      ).run(
        runId,
        project,
        prompt,
        'queued',
        'queued',
        null,
        null,
        base,
        now(),
        now(),
        selection ? JSON.stringify(selection) : null,
        modelConfig().model,
      );
      addMessage(
        db,
        project,
        'user',
        selection
          ? `修改选中元素：${selection.label || selection.text || selection.tag}（${selection.tag}）\n\n${prompt}`
          : prompt,
      );
      event(runId, 'queued', '任务已加入队列');
      queueMicrotask(pump);
      return runId;
    },
    cancel(runId) {
      const control = controllers.get(runId);
      if (control) control.abort();
      else {
        db.prepare(
          "UPDATE runs SET status='cancelled',error='任务已取消',updated_at=? WHERE id=? AND status='queued'",
        ).run(now(), runId);
      }
    },
    pump,
  };
}
