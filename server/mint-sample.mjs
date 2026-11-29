import { readFile } from 'node:fs/promises';
import { compileProject } from './compiler.mjs';
import { addChecks, id, transaction } from './db.mjs';
import sample from './samples/mint-ledger/manifest.json' with { type: 'json' };
import advice from './samples/mint-ledger/v3-advice.json' with { type: 'json' };

export const mintProjectId = sample.id;

export async function ensureMintSample(db, owner) {
  await ensureVersions(db, owner);
  db.prepare(
    "INSERT OR IGNORE INTO version_advice(version_id,status,suggestions) SELECT id,'ready',? FROM versions WHERE id=? AND project_id=?",
  ).run(JSON.stringify(advice.suggestions), advice.versionId, sample.id);
  migrateStorageDescriptions(db);
}

// Earlier demo releases saved these phrases in both the conversation and its run metadata.
// Only migrate display text for the bundled ledger. Version sources and ledger entries are snapshots.
function migrateStorageDescriptions(db) {
  if (db.prepare('PRAGMA user_version').get().user_version >= 1) return;
  const phrases = [
    [
      '用 localStorage 保存，刷新不丢失。',
      '账目保存在共享工作区，刷新页面或换一台设备打开，都能看到已有记录。',
    ],
    ['并在本地保存', '并将账目保存到共享工作区'],
    ['原有 localStorage 键和数据结构', '已有账目的数据格式'],
    ['通过 localStorage 保存记录', '将记录保存到共享工作区'],
    ['从 localStorage 读取交易记录', '从共享工作区读取交易记录'],
    ['已有本地记录', '已有共享记录'],
    ['布局及本地数据', '布局及共享数据'],
    ['同步更新本地存储和统计', '同步更新共享账本和统计'],
    ['写入 localStorage', '写回共享账本'],
    ['已有记录和 localStorage 数据结构', '已有记录和共享账本的数据格式'],
  ];
  db.function('mint_storage_copy', (value) => {
    if (value === null) return null;
    for (const [from, to] of phrases) value = value.replaceAll(from, to);
    return value;
  });
  transaction(db, () => {
    const versions = 'SELECT id FROM versions WHERE project_id=?';
    const runs = 'SELECT id FROM runs WHERE project_id=?';
    for (const [table, columns, where] of [
      ['projects', ['initial_prompt'], 'id=?'],
      ['messages', ['content'], 'project_id=?'],
      ['runs', ['prompt', 'plan'], 'project_id=?'],
      ['versions', ['summary'], 'project_id=?'],
      ['events', ['message'], 'run_id IN (' + runs + ')'],
      ['version_checks', ['label'], 'version_id IN (' + versions + ')'],
      ['version_advice', ['suggestions'], 'version_id IN (' + versions + ')'],
    ]) {
      const updates = columns.map((name) => name + '=mint_storage_copy(' + name + ')');
      db.prepare('UPDATE ' + table + ' SET ' + updates.join(',') + ' WHERE ' + where).run(
        sample.id,
      );
    }
    db.exec('PRAGMA user_version=1');
  });
}

async function ensureVersions(db, owner) {
  const exists = db.prepare('SELECT 1 FROM projects WHERE id=?');
  if (exists.get(sample.id)) return;
  const files = {};
  const snapshots = [];
  for (const version of sample.versions) {
    for (const [path, filename] of Object.entries(version.changes)) {
      const url = new URL('./samples/mint-ledger/' + filename, import.meta.url);
      files[path] = await readFile(url, 'utf8');
    }
    snapshots.push({ version, files: JSON.stringify(files), html: await compileProject(files) });
  }
  transaction(db, () => {
    if (exists.get(sample.id)) return;
    db.prepare(
      'INSERT INTO projects(id,user_id,title,current_version,created_at,updated_at) VALUES (?,?,?,?,?,?)',
    ).run(
      sample.id,
      owner,
      sample.title,
      sample.current_version,
      sample.created_at,
      sample.versions.at(-1).created_at,
    );
    const insert = db.prepare('INSERT INTO versions VALUES (?,?,?,?,?,?,?,?)');
    for (const { version, files, html } of snapshots) {
      insert.run(
        version.id,
        sample.id,
        version.number,
        version.summary,
        files,
        html,
        version.source,
        version.created_at,
      );
      addChecks(db, version.id, version.checks);
    }
    const message = db.prepare('INSERT INTO messages VALUES (?,?,?,?,?)');
    for (const { role, content, created_at } of sample.messages) {
      message.run(id(), sample.id, role, content, created_at);
    }
  });
}
