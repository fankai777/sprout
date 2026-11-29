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
