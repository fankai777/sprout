import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const defaultChecks = [
  '核心操作按需求正常工作，输入校验和空状态可用。',
  '新增或修改业务数据后刷新页面，数据仍然保留。',
  '桌面和手机预览布局正常，主要操作均可访问。',
];

export function addChecks(db, versionId, criteria) {
  const labels = Array.isArray(criteria)
    ? [
        ...new Set(
          criteria
            .filter((s) => typeof s === 'string')
            .map((s) => s.trim().slice(0, 500))
            .filter(Boolean),
        ),
      ].slice(0, 12)
    : [];
  const insert = db.prepare(
    'INSERT INTO version_checks(version_id,position,label,passed,updated_at) VALUES(?,?,?,0,NULL)',
  );
  (labels.length ? labels : defaultChecks).forEach((label, index) =>
    insert.run(versionId, index, label),
  );
}

export function getChecks(db, versionId) {
  return db
    .prepare(
      'SELECT position,label,passed,updated_at FROM version_checks WHERE version_id=? ORDER BY position',
    )
    .all(versionId)
    .map((item) => ({ ...item, passed: Boolean(item.passed) }));
}

export function openDatabase(path = process.env.DATABASE_PATH || './data/sprout.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),title TEXT NOT NULL,current_version TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),role TEXT NOT NULL,content TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),prompt TEXT NOT NULL,status TEXT NOT NULL,phase TEXT NOT NULL,plan TEXT,error TEXT,base_version TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs(project_id) WHERE status IN ('queued','running');
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,run_id TEXT NOT NULL REFERENCES runs(id),kind TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),number INTEGER NOT NULL,summary TEXT NOT NULL,files TEXT NOT NULL,html TEXT NOT NULL,source TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS publications(token TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),version_id TEXT NOT NULL REFERENCES versions(id),created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS version_checks(version_id TEXT NOT NULL REFERENCES versions(id),position INTEGER NOT NULL,label TEXT NOT NULL,passed INTEGER NOT NULL DEFAULT 0,updated_at TEXT,PRIMARY KEY(version_id,position));
    CREATE INDEX IF NOT EXISTS project_owner ON projects(user_id);
    CREATE INDEX IF NOT EXISTS project_messages ON messages(project_id);
    CREATE INDEX IF NOT EXISTS project_versions ON versions(project_id);
    CREATE TABLE IF NOT EXISTS version_advice(version_id TEXT PRIMARY KEY REFERENCES versions(id), status TEXT NOT NULL, suggestions TEXT NOT NULL DEFAULT '[]', error TEXT);
  `);
  const runColumns = new Set(
    db
      .prepare('PRAGMA table_info(runs)')
      .all()
      .map((column) => column.name),
  );
  if (!runColumns.has('selection')) db.exec('ALTER TABLE runs ADD COLUMN selection TEXT');
  if (!runColumns.has('model_name')) db.exec('ALTER TABLE runs ADD COLUMN model_name TEXT');
  if (
    !db
      .prepare('PRAGMA table_info(projects)')
      .all()
      .some((column) => column.name === 'initial_prompt')
  )
    db.exec('ALTER TABLE projects ADD COLUMN initial_prompt TEXT');
  // Older snapshots have no reliable run association, so use an honest generic checklist.
  transaction(db, () => {
    const missing = db
      .prepare(
        'SELECT id FROM versions WHERE NOT EXISTS (SELECT 1 FROM version_checks c WHERE c.version_id=versions.id)',
      )
      .all();
    for (const version of missing) addChecks(db, version.id);
  });
  return db;
}
export const id = () => randomUUID();
export const now = () => new Date().toISOString();
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function addMessage(db, project, role, content) {
  db.prepare('INSERT INTO messages VALUES (?,?,?,?,?)').run(id(), project, role, content, now());
}
export function addVersion(db, project, files, html, summary, source = 'ai', criteria) {
  return transaction(db, () => {
    const versionId = id();
    const number = db
      .prepare('SELECT COALESCE(MAX(number),0)+1 AS n FROM versions WHERE project_id=?')
      .get(project).n;
    db.prepare('INSERT INTO versions VALUES (?,?,?,?,?,?,?,?)').run(
      versionId,
      project,
      number,
      summary,
      JSON.stringify(files),
      html,
      source,
      now(),
    );
    db.prepare('UPDATE projects SET current_version=?,updated_at=? WHERE id=?').run(
      versionId,
      now(),
      project,
    );
    addChecks(db, versionId, criteria);
    return versionId;
  });
}
