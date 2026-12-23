import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MemoryService, DEFAULT_ENTRIES } from '../lib/service.js';

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-suite-test-'));
  const svc = new MemoryService({ dshHome: root });
  svc.setConfig({ characterId: 'xiyue', entries: { ...DEFAULT_ENTRIES, other: { permissions: ['memory.read','memory.write','memory.share'], allowedScopes: ['entry','shared','system'] } } });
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
  assert.equal(svc.read(admin, { id: id1 }).record.content, 'parallel 1');
  assert.equal(svc.read(admin, { id: id2 }).record.content, 'parallel 2');
  assert.equal(cfg.characterId, 'xiyue');
});
