import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MemoryService, DEFAULT_ENTRIES } from '../lib/service.js';
import { buildTools } from '../lib/index.js';

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-suite-test-'));
  const svc = new MemoryService({ dshHome: root });
  svc.setConfig({ characterId: 'xiyue', entries: { ...DEFAULT_ENTRIES, admin: { permissions: ['memory.read','memory.write','memory.share','memory.share.approve','memory.review','memory.admin'], allowedScopes: ['entry','shared','system','quarantine'] }, other: { permissions: ['memory.read','memory.write','memory.share'], allowedScopes: ['entry','shared','system'] } } });
  return { root, svc };
}
const main = { characterId: 'xiyue', entryId: 'dsh-main', actorId: 'owner', sessionId: 's1' };
const admin = { characterId: 'xiyue', entryId: 'admin', actorId: 'owner', sessionId: 's1' };
const other = { characterId: 'xiyue', entryId: 'other', actorId: 'u2', sessionId: 's2' };
const base = { type: ['Semantic'], sourceType: 'user_statement' };
const errCode = (fn, code) => assert.throws(fn, (e) => e.code === code);

test('B1: required key, same key same payload, different payload conflict, entry binding', () => {
  const { svc } = setup();
  errCode(() => svc.remember(main, { content: 'x', ...base }), 'E_VALIDATION');
  const a = svc.remember(main, { content: 'alpha memory', ...base, idempotencyKey: 'k1' });
  const b = svc.remember(main, { content: 'alpha memory', ...base, idempotencyKey: 'k1' });
  assert.equal(a.record.id, b.record.id); assert.equal(a.revisionId, b.revisionId);
  errCode(() => svc.remember(main, { content: 'different', ...base, idempotencyKey: 'k1' }), 'E_CONFLICT');
  const c = svc.remember(other, { content: 'other entry memory', ...base, idempotencyKey: 'k1' });
  assert.notEqual(c.record.id, a.record.id);
  errCode(() => svc.read(main, { id: c.record.id }), 'E_NOT_FOUND');
});

test('B2: creation writes create revision (prev 0 / new 1) and returns revisionId', () => {
  const { svc } = setup();
  const r = svc.remember(main, { content: 'revision test', ...base, idempotencyKey: 'k-create' });
  const hist = svc.revisionList(admin, { memoryId: r.record.id });
  assert.equal(hist.items.length, 1);
  const rev = hist.items[0];
  assert.equal(rev.changeType, 'create'); assert.equal(rev.previousVersion, 0); assert.equal(rev.newVersion, 1);
  assert.equal(rev.id, r.revisionId); assert.equal(r.record.version, 1);
  const u = svc.update(main, { id: r.record.id, expectedVersion: 1, patch: { content: 'revision test 2' }, reason: 'fix', idempotencyKey: 'k-upd' });
  assert.equal(u.record.version, 2);
  const hist2 = svc.revisionList(admin, { memoryId: r.record.id });
  assert.equal(hist2.items.length, 2); assert.equal(hist2.items[1].changeType, 'edit'); assert.equal(hist2.items[1].previousVersion, 1); assert.equal(hist2.items[1].newVersion, 2);
  assert.equal(svc.read(admin, { id: r.record.id, version: 1 }).record.content, 'revision test');
});

test('recall is pure read (no write, no updatedAt change, journal length unchanged)', () => {
  const { svc } = setup();
  const r = svc.remember(main, { content: 'the quick brown fox jumps', ...base, tags: ['fox'], idempotencyKey: 'k-recall' });
  const before = fs.statSync(svc.journalFile()).size;
  const beforeRec = svc.read(main, { id: r.record.id }).record;
  const got = svc.recall(main, { query: 'brown fox', topN: 5 });
  assert.equal(got.items.length, 1); assert.equal(got.items[0].record.id, r.record.id);
  const after = svc.read(main, { id: r.record.id }).record;
  assert.deepEqual(after, beforeRec);
  assert.equal(fs.statSync(svc.journalFile()).size, before);
});

test('consolidate is non-destructive; per-record expectedVersion; restore keeps history', () => {
  const { svc } = setup();
  const a = svc.remember(main, { content: 'alpha beta gamma delta', ...base, idempotencyKey: 'k-a' }).record;
  const b = svc.remember(main, { content: 'alpha beta gamma delta epsilon', ...base, idempotencyKey: 'k-b' }).record;
  const groups = svc.deduplicate(main, { threshold: 0.5 }).groups;
  assert.ok(groups.length >= 1);
  errCode(() => svc.consolidate(main, { apply: true, groups: [{ canonicalId: a.id, duplicates: [{ id: b.id }] }], expectedVersions: { [b.id]: 99, [a.id]: 1 }, idempotencyKey: 'k-cons-bad' }), 'E_VERSION_MISMATCH');
  assert.equal(svc.read(main, { id: b.id }).record.status, 'active');
  const res = svc.consolidate(main, { apply: true, groups: [{ canonicalId: a.id, duplicates: [{ id: b.id }] }], expectedVersions: { [b.id]: 1, [a.id]: 1 }, idempotencyKey: 'k-cons' });
  assert.equal(res.applied.length, 1);
  const archived = svc.read(main, { id: b.id, includeArchived: true }).record;
  assert.equal(archived.status, 'archived'); assert.equal(archived.supersededBy, a.id);
  assert.equal(archived.content, b.content); // original content preserved
  assert.ok(svc.revisionList(admin, { memoryId: b.id }).items.some(x => x.changeType === 'merge'));
  const restored = svc.restore(main, { id: b.id, expectedVersion: archived.version, reason: 'undo', idempotencyKey: 'k-restore' });
  assert.equal(restored.record.status, 'active');
  assert.equal(restored.record.version, archived.version + 1);
  // idempotent replay returns same result (no extra version)
  const again = svc.restore(main, { id: b.id, expectedVersion: archived.version, reason: 'undo', idempotencyKey: 'k-restore' });
  assert.equal(again.record.version, restored.record.version);
});

test('permissions: quarantine, restricted, shared approve/revoke and revoke invalidation', () => {
  const { svc } = setup();
  const q = svc.remember(admin, { content: 'legacy-ish', ...base, privacyScope: 'quarantine', idempotencyKey: 'k-q' }).record;
  errCode(() => svc.read(main, { id: q.id }), 'E_NOT_FOUND');
  const reviewed = svc.migrationReview(admin, { items: [{ recordId: q.id, targetScope: 'entry', sourceEntryId: 'dsh-main', expectedVersion: 1 }], reason: 'reviewed', idempotencyKey: 'k-rev' });
  assert.equal(reviewed.items[0].record.privacyScope, 'entry');
  assert.equal(svc.read(main, { id: q.id }).record.content, 'legacy-ish');

  const restricted = svc.remember(admin, { content: 'secret', ...base, privacyScope: 'system', sensitivity: 'restricted', idempotencyKey: 'k-restricted' }).record;
  errCode(() => svc.read(main, { id: restricted.id }), 'E_NOT_FOUND');

  const src = svc.remember(main, { content: 'share me', ...base, sensitivity: 'normal', idempotencyKey: 'k-src' }).record;
  const sp = svc.sharePropose(main, { sourceMemoryId: src.id, reason: 'ok', idempotencyKey: 'k-propose' }).share;
  const ap = svc.shareApprove(admin, { shareId: sp.id, reason: 'ok', idempotencyKey: 'k-approve' });
  assert.equal(ap.share.status, 'approved'); assert.ok(ap.sharedRecord);
  assert.equal(svc.read(other, { id: ap.sharedRecord.id }).record.content, 'share me');
  const rv = svc.shareRevoke(main, { shareId: sp.id, reason: 'undo', idempotencyKey: 'k-revoke' });
  assert.equal(rv.share.status, 'revoked');
  errCode(() => svc.read(other, { id: ap.sharedRecord.id }), 'E_NOT_FOUND');
  assert.equal(svc.read(main, { id: src.id }).record.content, 'share me');
  // replaying approve with same key must not return cached result after revoke
  errCode(() => svc.shareApprove(admin, { shareId: sp.id, reason: 'ok', idempotencyKey: 'k-approve' }), 'E_FORBIDDEN');
});

test('idempotency permission recheck after permission revocation', () => {
  const { svc } = setup();
  const r = svc.remember(main, { content: 'cached', ...base, idempotencyKey: 'k-perm' });
  const cfg = JSON.parse(fs.readFileSync(svc.cfgFile(), 'utf8'));
  cfg.entries['dsh-main'].permissions = cfg.entries['dsh-main'].permissions.filter(p => p !== 'memory.read' && p !== 'memory.review');
  svc.setConfig(cfg);
  errCode(() => svc.remember(main, { content: 'cached', ...base, idempotencyKey: 'k-perm' }), 'E_FORBIDDEN');
  assert.equal(svc.read(admin, { id: r.record.id }).record.content, 'cached');
});

test('diary create revision and idempotency; batch consolidation per-record version', () => {
  const { svc } = setup();
  const d = svc.diaryWrite(main, { content: 'today was calm', mood: 'calm', idempotencyKey: 'k-diary' });
  assert.equal(d.record.type[0], 'Diary'); assert.equal(d.record.version, 1);
  const again = svc.diaryWrite(main, { content: 'today was calm', mood: 'calm', idempotencyKey: 'k-diary' });
  assert.equal(again.record.id, d.record.id);
  assert.equal(svc.diaryRead(main, { limit: 5 }).items.length, 1);
  assert.equal(svc.revisionList(admin, { memoryId: d.record.id }).items[0].changeType, 'create');
});

test('concurrent writers from two processes both persist (file lock)', async () => {
  const { root } = setup();
  const worker = path.join(process.cwd(), 'test', 'worker-remember.mjs');
  const run = (i) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [worker, String(i)], { env: { ...process.env, TEST_HOME: root, DSH_HOME: root }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; p.stdout.on('data', d => out += d); p.on('error', reject); p.on('close', (code) => code === 0 ? resolve(out.trim()) : reject(new Error('worker exit ' + code)));
  });
  const [id1, id2] = await Promise.all([run(1), run(2)]);
  assert.notEqual(id1, id2);
  const svc = new MemoryService({ dshHome: root });
  const cfg = JSON.parse(fs.readFileSync(svc.cfgFile(), 'utf8'));
  assert.equal(svc.read(main, { id: id1 }).record.content, 'parallel 1');
  assert.equal(svc.read(main, { id: id2 }).record.content, 'parallel 2');
  assert.equal(cfg.characterId, 'xiyue');
});


test('revise uses strict whitelist (cannot alter privacyScope/sourceEntryId/sensitivity/type)', () => {
  const { svc } = setup();
  const r = svc.remember(main, { content: 'revise original', ...base, sensitivity: 'normal', idempotencyKey: 'k-r' });
  errCode(() => svc.revise(main, { id: r.record.id, expectedVersion: 1, patch: { privacyScope: 'shared', sourceEntryId: 'admin', sensitivity: 'normal', type: ['Identity'] }, reason: 'bad', idempotencyKey: 'k-rv-bad' }), 'E_VALIDATION');
  const cur = svc.read(main, { id: r.record.id }).record;
  assert.equal(cur.privacyScope, 'entry'); assert.equal(cur.sourceEntryId, 'dsh-main'); assert.equal(cur.sensitivity, 'normal'); assert.equal(cur.version, 1);
  const ok = svc.revise(main, { id: r.record.id, expectedVersion: 1, patch: { content: 'revise corrected' }, reason: 'fix', idempotencyKey: 'k-rv-ok' });
  assert.equal(ok.record.content, 'revise corrected'); assert.equal(ok.record.version, 2);
});

test('admin is not in defaults; admin entry requires explicit 0600 config', () => {
  const { svc } = setup();
  const fresh = new MemoryService({ dshHome: fs.mkdtempSync(path.join(os.tmpdir(), 'mind-admin-')) });
  errCode(() => fresh.stats({ characterId: 'xiyue', entryId: 'admin', actorId: 'x', sessionId: 's' }), 'E_UNAUTHORIZED');
  fresh.setConfig({ characterId: 'xiyue', entries: { admin: { permissions: ['memory.read','memory.admin'], allowedScopes: ['entry','shared','system','quarantine'] } } });
  fs.chmodSync(fresh.cfgFile(), 0o644);
  errCode(() => fresh.stats({ characterId: 'xiyue', entryId: 'admin', actorId: 'x', sessionId: 's' }), 'E_FORBIDDEN');
  fs.chmodSync(fresh.cfgFile(), 0o600);
  assert.equal(fresh.stats({ characterId: 'xiyue', entryId: 'admin', actorId: 'x', sessionId: 's' }).total, 0);
  // default entries contain no admin
  assert.equal(DEFAULT_ENTRIES.admin, undefined);
  // tool layer exposes no admin-only tools
  const names = buildTools(svc).map(x => x.name);
  assert.ok(names.includes('mind_share_propose')); assert.ok(!names.includes('mind_share_approve')); assert.ok(!names.includes('mind_migration_review')); assert.ok(!names.includes('mind_update_sensitivity'));
});

test('recall uses filters + time decay + one-hop graph expansion (pure read)', () => {
  const { svc } = setup();
  const old = svc.remember(main, { content: 'nebula project note', ...base, tags: ['space'], createdAt: 1700000000000, idempotencyKey: 'k-old' }).record;
  const recent = svc.remember(main, { content: 'nebula project note', ...base, tags: ['space'], idempotencyKey: 'k-recent' }).record;
  const related = svc.remember(main, { content: 'unrelated wording', ...base, tags: ['other'], idempotencyKey: 'k-linked' }).record;
  svc.relate(main, { fromId: recent.id, toId: related.id, relationType: 'related_to', weight: 0.8, idempotencyKey: 'k-rel' });
  const all = svc.recall(main, { query: 'nebula', topN: 10 });
  assert.ok(all.items.some(x => x.record.id === old.id));
  assert.ok(all.items.some(x => x.record.id === recent.id));
  const oldScore = all.items.find(x => x.record.id === old.id).score, newScore = all.items.find(x => x.record.id === recent.id).score;
  assert.ok(newScore > oldScore); // time decay
  assert.ok(all.items.some(x => x.record.id === related.id)); // graph expansion
  const filtered = svc.recall(main, { query: 'nebula', filters: { tags: ['space'] } });
  assert.equal(filtered.items.some(x => x.record.id === related.id), false);
  const journalSize = fs.statSync(svc.journalFile()).size;
  svc.recall(main, { query: 'nebula' });
  assert.equal(fs.statSync(svc.journalFile()).size, journalSize);
});

test('journal corruption is detected; torn tail can be quarantined/recovered; interior corruption is not auto-truncated', () => {
  const { svc } = setup();
  const a = svc.remember(main, { content: 'journal keep', ...base, idempotencyKey: 'k-j1' }).record;
  fs.appendFileSync(svc.journalFile(), '{"format":"dsm-commit-v1","seq":"partial'); // torn tail
  errCode(() => svc.read(main, { id: a.id }), 'E_STORAGE');
  const rep = svc.recoverJournal(admin);
  assert.equal(rep.recovered, true); assert.ok(fs.existsSync(rep.quarantinedPath));
  assert.equal(svc.read(main, { id: a.id }).record.content, 'journal keep');
  assert.equal(svc.verifyJournal(admin).ok, true);

  const { svc: svc2 } = setup();
  const b = svc2.remember(main, { content: 'interior one', ...base, idempotencyKey: 'k-j2' }).record;
  svc2.remember(main, { content: 'interior two', ...base, idempotencyKey: 'k-j3' });
  const lines = fs.readFileSync(svc2.journalFile(), 'utf8').trimEnd().split('\n');
  lines[0] = lines[0].slice(0, -20) + 'X' + lines[0].slice(-19); // damage an interior line
  fs.writeFileSync(svc2.journalFile(), lines.join('\n') + '\n');
  errCode(() => svc2.read(main, { id: b.id }), 'E_STORAGE');
  errCode(() => svc2.recoverJournal(admin), 'E_STORAGE');
});

test('stale lock owned by a dead process is reclaimed; live/foreign lock is not taken', () => {
  const { svc } = setup();
  const lock = { pid: 999999, host: os.hostname(), token: 'dead', procStart: null, createdAt: Date.now() };
  fs.mkdirSync(path.dirname(svc.lockFile), { recursive: true });
  fs.writeFileSync(svc.lockFile, JSON.stringify(lock));
  const r = svc.remember(main, { content: 'after dead lock', ...base, idempotencyKey: 'k-lock' });
  assert.equal(r.record.content, 'after dead lock');
  assert.equal(fs.existsSync(svc.lockFile), false); // released only our lock

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-live-lock-'));
  const fast = new MemoryService({ dshHome: root, lockTimeoutMs: 150 });
  const live = { pid: process.pid, host: os.hostname(), token: 'other', procStart: fast._procStart(process.pid), createdAt: Date.now() };
  fs.mkdirSync(path.dirname(fast.lockFile), { recursive: true });
  fs.writeFileSync(fast.lockFile, JSON.stringify(live));
  errCode(() => fast.remember({ characterId: 'xiyue', entryId: 'dsh-main', actorId: 'o', sessionId: 's' }, { content: 'blocked', ...base, idempotencyKey: 'k-live' }), 'E_LOCK_TIMEOUT');
  assert.equal(JSON.parse(fs.readFileSync(fast.lockFile, 'utf8')).token, 'other'); // live lock not stolen
});

test('consolidate rejects self-merge, repeated records, empty duplicate sets', () => {
  const { svc } = setup();
  const a = svc.remember(main, { content: 'consolidate one', ...base, idempotencyKey: 'k-c1' }).record;
  const b = svc.remember(main, { content: 'consolidate two', ...base, idempotencyKey: 'k-c2' }).record;
  errCode(() => svc.consolidate(main, { apply: true, groups: [{ canonicalId: a.id, duplicates: [{ id: a.id }] }], expectedVersions: { [a.id]: 1 }, idempotencyKey: 'k-c-bad1' }), 'E_VALIDATION');
  errCode(() => svc.consolidate(main, { apply: true, groups: [{ canonicalId: a.id, duplicates: [{ id: b.id }, { id: b.id }] }], expectedVersions: { [a.id]: 1, [b.id]: 1 }, idempotencyKey: 'k-c-bad2' }), 'E_VALIDATION');
  errCode(() => svc.consolidate(main, { apply: true, groups: [{ canonicalId: a.id, duplicates: [] }], expectedVersions: {}, idempotencyKey: 'k-c-bad3' }), 'E_VALIDATION');
});

test('conflict detect/list/resolve: non-destructive resolution and revision', () => {
  const { svc } = setup();
  const a = svc.remember(main, { content: 'conflict alpha', ...base, idempotencyKey: 'k-cfa' }).record;
  const b = svc.remember(main, { content: 'conflict beta', ...base, idempotencyKey: 'k-cfb' }).record;
  const det = svc.conflictDetect(main, { pairs: [{ aId: a.id, bId: b.id, kind: 'contradiction' }], idempotencyKey: 'k-cfd' });
  assert.equal(det.conflicts.length, 1);
  const cf = det.conflicts[0];
  assert.equal(cf.status, 'open'); assert.deepEqual(cf.recordIds, [a.id, b.id]);
  assert.equal(svc.conflictList(main, { status: 'open' }).total, 1);
  const res = svc.conflictResolve(main, { conflictId: cf.id, action: 'prefer_a', expectedVersions: { [b.id]: 1 }, reason: 'a wins', idempotencyKey: 'k-cfr' });
  assert.equal(res.conflict.status, 'resolved');
  assert.equal(svc.read(main, { id: b.id, includeArchived: true }).record.status, 'archived');
  assert.equal(svc.read(main, { id: b.id, includeArchived: true }).record.supersededBy, a.id);
  assert.ok(svc.revisionList(admin, { memoryId: b.id }).items.some(r => r.changeType === 'conflict_resolve'));
  assert.equal(svc.read(main, { id: a.id }).record.status, 'active');
});

test('export/import verify checksum and replay changes idempotently', () => {
  const { svc, root } = setup();
  const a = svc.remember(main, { content: 'portable memory', ...base, idempotencyKey: 'k-exp-a' }).record;
  svc.archive(main, { id: a.id, expectedVersion: 1, reason: 'arch', idempotencyKey: 'k-exp-arch' });
  const outDir = path.join(root, 'export-out');
  const exp = svc.export(admin, { outDir, idempotencyKey: 'k-export' });
  assert.equal(svc.verify(admin, { manifestPath: exp.manifestPath }).ok, true);
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-import-'));
  const svc2 = new MemoryService({ dshHome: root2 });
  svc2.setConfig({ characterId: 'xiyue', entries: { ...DEFAULT_ENTRIES, admin: { permissions: ['memory.read','memory.admin'], allowedScopes: ['entry','shared','system','quarantine'] } } });
  assert.equal(svc2.import(admin, { manifestPath: exp.manifestPath, dryRun: true }).valid, true);
  const imp = svc2.import(admin, { manifestPath: exp.manifestPath, dryRun: false, idempotencyKey: 'k-import' });
  assert.ok(imp.imported >= 2);
  const rec = svc2.read(admin, { id: a.id, includeArchived: true }).record;
  assert.equal(rec.content, 'portable memory'); assert.equal(rec.status, 'archived'); // deletion state replayed
  const again = svc2.import(admin, { manifestPath: exp.manifestPath, dryRun: false, idempotencyKey: 'k-import-2' });
  assert.equal(again.imported, 0);
});

test('backup/verify/rollback restores journal and preserves post-backup delta export', () => {
  const { svc, root } = setup();
  const a = svc.remember(main, { content: 'before backup', ...base, idempotencyKey: 'k-b1' }).record;
  const backupDir = path.join(root, 'backup-out');
  const bk = svc.backup(admin, { outDir: backupDir, idempotencyKey: 'k-backup' });
  assert.equal(svc.verify(admin, { manifestPath: bk.manifestPath }).ok, true);
  const b = svc.remember(main, { content: 'after backup', ...base, idempotencyKey: 'k-b2' }).record;
  const rb = svc.rollback(admin, { manifestPath: bk.manifestPath, idempotencyKey: 'k-rollback' });
  assert.ok(rb.deltaCommits >= 1); assert.ok(fs.existsSync(rb.deltaExport));
  assert.equal(svc.read(main, { id: a.id }).record.content, 'before backup');
  errCode(() => svc.read(main, { id: b.id }), 'E_NOT_FOUND');
  assert.equal(svc.verifyJournal(admin).ok, true);
});

test('legacy migration imports nodes/edges/diary into quarantine; review can promote', () => {
  const { svc, root } = setup();
  const legacyDir = path.join(root, 'mind', 'seas', 'xiyue');
  fs.mkdirSync(path.join(legacyDir, 'diary'), { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'mind_graph.json'), JSON.stringify({ version: 1, nodes: [
    { id: 'n1', text: 'legacy node one', level: 'core', tags: ['a'], source: 'owner', created: 1700000000, updated: 1700000001, weight: 2, hits: 3, raw: 'r1' },
    { id: 'n2', text: 'legacy node two', level: 'normal', tags: ['b'], source: 'self', created: 1700000002, updated: 1700000003, weight: 1, hits: 0, raw: '' },
  ], edges: [['n1', 'n2', 0.6, 'a']] }));
  fs.writeFileSync(path.join(legacyDir, 'diary', 'riji.jsonl'), JSON.stringify({ 时间: '2026-12-20 10:00', 心情: 'calm', 内容: 'legacy diary' }) + '\n');
  const dry = svc.migrateLegacy(admin, { sea: 'xiyue', dryRun: true });
  assert.equal(dry.nodes, 2); assert.equal(dry.diary, 1);
  const mig = svc.migrateLegacy(admin, { sea: 'xiyue', dryRun: false, idempotencyKey: 'k-mig' });
  assert.equal(mig.importedNodes, 2); assert.equal(mig.importedDiary, 1); assert.equal(mig.relations, 1);
  const n1 = svc.read(admin, { id: 'n1' }).record;
  assert.equal(n1.privacyScope, 'quarantine'); assert.equal(n1.sourceEntryId, null); assert.equal(n1.legacy.level, 'core');
  errCode(() => svc.read(main, { id: 'n1' }), 'E_NOT_FOUND');
  const rev = svc.migrationReview(admin, { items: [{ recordId: 'n1', targetScope: 'entry', sourceEntryId: 'dsh-main', expectedVersion: 1 }], reason: 'reviewed', idempotencyKey: 'k-mig-rev' });
  assert.equal(svc.read(main, { id: 'n1' }).record.content, 'legacy node one');
  const g = svc.graphQuery(admin, { startIds: ['n1'], depth: 2 });
  assert.ok(g.relations.some(r => r.legacy && r.legacy.tag === 'a'));
});


test('compat: legacy core tool names are retained and admin ops stay off the model tool layer', () => {
  const { svc } = setup(); const names = buildTools(svc).map(x => x.name);
  for (const n of ['mind_remember','mind_recall','mind_find','mind_read','mind_diary_write','mind_diary_read','mind_stats','mind_consolidate']) assert.ok(names.includes(n), n);
  for (const n of ['mind_share_approve','mind_update_sensitivity','mind_migration_review','mind_export','mind_rollback','mind_conflict_resolve']) assert.ok(!names.includes(n), n);
  const dry = svc.consolidate(main, {}); assert.equal(dry.dryRun, true);
});
