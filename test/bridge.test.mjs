import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BridgeQueue } from '../lib/bridge-queue.js';

const mk = () => new BridgeQueue({ dshHome: fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-test-')), ackGraceMs: 0 });
const ev = (id) => ({ eventId: id, characterId: 'xiyue', entryId: 'android-pet', type: 'interaction.pet.tap', payload: { x: 1 } });

test('bridge: enqueue immutable message, delivery metadata separate, receive/ack once, ack cleanup', () => {
  const q = mk(); const msg = q.enqueue(ev('e1'));
  const files = fs.readdirSync(q.outbox); assert.equal(files.length, 1);
  const raw = fs.readFileSync(path.join(q.outbox, files[0]), 'utf8'); const parsed = JSON.parse(raw);
  assert.equal(parsed.eventId, 'e1'); assert.equal('attempt' in parsed, false);
  const sender = JSON.parse(fs.readFileSync(q.senderFile, 'utf8')); assert.equal(sender.delivery[msg.messageId].status, 'PENDING');
  let count = 0; const r = q.receiveOnce(() => { count++; });
  assert.equal(r.status, 'processed'); assert.equal(count, 1);
  assert.ok(fs.existsSync(q._ackPath(msg.messageId)));
  assert.equal(fs.readFileSync(path.join(q.outbox, files[0]), 'utf8'), raw); // outbox untouched by receiver
  const ch = q.pollAcks(); assert.equal(ch[0].status, 'DONE'); assert.equal(fs.readdirSync(q.outbox).length, 0);
  const removed = q.cleanupAcks(Date.now() + 1000); assert.equal(removed.length, 1);
});

test('bridge: duplicate eventId is acked duplicate without invoking handler again', () => {
  const q = mk(); q.enqueue(ev('e2')); q.enqueue(ev('e2'));
  let count = 0; assert.equal(q.receiveOnce(() => { count++; }).status, 'processed');
  assert.equal(q.receiveOnce(() => { count++; }).status, 'duplicate'); assert.equal(count, 1);
});

test('bridge: retryable failure writes error ACK, blocks cursor; next success continues', () => {
  const q = mk(); const msg = q.enqueue(ev('e3'));
  let first = true;
  const out = q.receiveOnce(() => { if (first) { first = false; const e = new Error('busy'); e.retryable = true; throw e; } });
  assert.equal(out.status, 'retry'); assert.equal((fs.existsSync(q.receiverFile) ? JSON.parse(fs.readFileSync(q.receiverFile, 'utf8')) : { lastSeq: 0 }).lastSeq, 0);
  const ack = JSON.parse(fs.readFileSync(q._ackPath(msg.messageId), 'utf8'));
  assert.equal(ack.status, 'error'); assert.equal(ack.retryable, true);
  assert.equal(q.receiveOnce(() => {}).status, 'processed');
});

test('bridge: rejected ack moves message to deadletter via sender poll; quarantine kept for invalid file', () => {
  const q = mk(); const msg = q.enqueue(ev('e4'));
  q._atomicWrite(q._ackPath(msg.messageId), { protocolVersion: '1.0', messageId: msg.messageId, eventId: 'e4', status: 'rejected', ackedAt: Date.now() });
  const ch = q.pollAcks(); assert.equal(ch[0].status, 'DEAD');
  assert.equal(fs.readdirSync(q.deadletter).length, 1); assert.equal(fs.readdirSync(q.outbox).length, 0);

  const q2 = mk(); const badFile = path.join(q2.outbox, '000000000001-bad.json'); fs.writeFileSync(badFile, '{not json');
  assert.equal(q2.receiveOnce(() => {}).status, 'rejected');
  assert.equal(fs.readdirSync(q2.quarantine).length, 1);
  assert.equal(fs.readdirSync(q2.deadletter).length, 0); // sender hasn't polled ack yet
});


test('bridge: nextRetryAt gate, pollAcks backoff, maxAttempts -> DEAD/deadletter', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-retry-'));
  const q = new BridgeQueue({ dshHome: root, maxAttempts: 2, retryBaseMs: 1000, ackTimeoutMs: 100000 });
  const msg = q.enqueue(ev('e-retry')); const fail = () => { const e = new Error('busy'); e.retryable = true; throw e; };
  let t = 5000;
  assert.equal(q.receiveOnce(fail, { now: t }).status, 'retry');
  const ch1 = q.pollAcks(t);
  assert.equal(ch1[0].attempt, 2); assert.ok(ch1[0].nextRetryAt > t);
  assert.equal(q.receiveOnce(() => {}, { now: t + 1 }).status, 'wait'); // nextRetryAt not reached
  assert.equal(q.receiveOnce(fail, { now: ch1[0].nextRetryAt }).status, 'retry');
  const ch2 = q.pollAcks(ch1[0].nextRetryAt + 1);
  assert.equal(ch2[0].status, 'DEAD');
  assert.equal(fs.readdirSync(q.deadletter).length, 1); assert.equal(fs.readdirSync(q.outbox).length, 0);
  const st = JSON.parse(fs.readFileSync(q.senderFile, 'utf8')); assert.equal(st.delivery[msg.messageId].deadReason, 'max_attempts');
});

test('bridge: tick timeout scheduling, nextRetryAt check and deadletter', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-tick-'));
  const q = new BridgeQueue({ dshHome: root, maxAttempts: 2, retryBaseMs: 100, ackTimeoutMs: 100 });
  q.enqueue(ev('e-tick')); const st = JSON.parse(fs.readFileSync(q.senderFile, 'utf8')); const d = Object.values(st.delivery)[0];
  assert.equal(q.tick(d.createdAt + 50).length, 0);
  const c1 = q.tick(d.createdAt + 200); assert.equal(c1[0].attempt, 2); assert.ok(c1[0].nextRetryAt > d.createdAt + 200);
  assert.equal(q.tick(c1[0].nextRetryAt - 1).length, 0); // nextRetryAt not yet reached
  const c2 = q.tick(c1[0].nextRetryAt); assert.equal(c2[0].status, 'DEAD');
  assert.equal(fs.readdirSync(q.deadletter).length, 1);
});

test('bridge: sender/receiver state corruption throws E_STORAGE (no silent reset)', () => {
  const q = mk(); q.enqueue(ev('e-c'));
  fs.writeFileSync(q.senderFile, '{broken');
  assert.throws(() => q.enqueue(ev('e-c2')), e => e.code === 'E_STORAGE');
  const q2 = mk(); fs.writeFileSync(q2.receiverFile, '{broken');
  assert.throws(() => q2.receiveOnce(() => {}), e => e.code === 'E_STORAGE');
});

test('bridge: orphan outbox message after enqueue crash is recovered', () => {
  const q = mk();
  const msg = { protocolVersion: '1.0', messageId: 'q_orphan', eventId: 'e-orphan', characterId: 'xiyue', entryId: 'android-pet', type: 'interaction.pet.tap', occurredAt: 1, payload: {}, createdAt: 1 };
  fs.writeFileSync(path.join(q.outbox, '000000000001-q_orphan.json'), JSON.stringify(msg));
  fs.writeFileSync(q.senderFile, JSON.stringify({ nextSeq: 1, delivery: {} })); // crash before state update
  const rec = q.recover(); assert.ok(rec.changed.some(x => x.recovered === 'orphan_outbox'));
  const st = JSON.parse(fs.readFileSync(q.senderFile, 'utf8'));
  assert.equal(st.delivery.q_orphan.status, 'PENDING'); assert.equal(st.nextSeq, 2);
  assert.equal(q.receiveOnce(() => {}, { now: 100 }).status, 'processed');
});

test('bridge: handler side effect done but ACK write fails -> retry uses same idempotencyKey, side effect once', () => {
  const q = mk(); const msg = q.enqueue(ev('e-acl')); const effects = new Map(); let calls = 0;
  const handler = (_msg, { idempotencyKey }) => { calls++; if (!effects.has(idempotencyKey)) effects.set(idempotencyKey, 1); };
  const orig = q._atomicWrite.bind(q); let failOnce = true;
  q._atomicWrite = (file, obj) => { if (failOnce && file === q._ackPath(msg.messageId)) { failOnce = false; throw new Error('crash before ack'); } return orig(file, obj); };
  assert.throws(() => q.receiveOnce(handler, { now: 100 }), /crash before ack/);
  assert.equal(calls, 1); assert.equal((fs.existsSync(q.receiverFile) ? JSON.parse(fs.readFileSync(q.receiverFile, 'utf8')) : { lastSeq: 0 }).lastSeq, 0);
  assert.equal(q.receiveOnce(handler, { now: 101 }).status, 'processed');
  assert.equal(calls, 2); assert.equal(effects.size, 1); // same event-level idempotencyKey -> one side effect
});

test('bridge: two processes enqueue concurrently without collision (queue lock)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-conc-'));
  const worker = path.join(process.cwd(), 'test', 'worker-enqueue.mjs');
  const run = (i) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [worker, String(i)], { env: { ...process.env, TEST_HOME: root }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; p.stdout.on('data', d => out += d); p.on('error', reject); p.on('close', c => c === 0 ? resolve(out.trim()) : reject(new Error('worker ' + c)));
  });
  await Promise.all([run(1), run(2)]);
  const q = new BridgeQueue({ dshHome: root }); const files = q._messageFiles(); const st = JSON.parse(fs.readFileSync(q.senderFile, 'utf8'));
  assert.equal(files.length, 10); assert.equal(Object.keys(st.delivery).length, 10); assert.equal(st.nextSeq, 11);
  assert.equal(new Set(files.map(f => f.seq)).size, 10);
});

test('bridge: crash after ACK before receiver state -> recover without re-running handler', () => {
  const q = mk(); const msg = q.enqueue(ev('e-ackstate')); let calls = 0;
  const orig = q._atomicWrite.bind(q); let failReceiverSave = true;
  q._atomicWrite = (file, obj) => { if (failReceiverSave && file === q.receiverFile) { failReceiverSave = false; throw new Error('crash before receiver state'); } return orig(file, obj); };
  assert.throws(() => q.receiveOnce(() => { calls++; }, { now: 100 }), /crash before receiver state/);
  assert.equal(calls, 1); assert.ok(fs.existsSync(q._ackPath(msg.messageId)));
  assert.equal(fs.existsSync(q.receiverFile), false);
  const r = q.receiveOnce(() => { calls++; }, { now: 101 });
  assert.equal(r.status, 'processed'); assert.equal(r.recovered, true); assert.equal(calls, 1);
  assert.equal(JSON.parse(fs.readFileSync(q.receiverFile, 'utf8')).lastSeq, 1);
});

test('bridge: field validation rejects missing/invalid fields and quarantines message', () => {
  const q = mk();
  const bad = { protocolVersion: '1.0', messageId: 'q_bad', eventId: 'e-bad', characterId: '', entryId: 'android-pet', type: 'interaction.pet.tap', occurredAt: 1, payload: {}, createdAt: 1 };
  fs.writeFileSync(path.join(q.outbox, '000000000001-q_bad.json'), JSON.stringify(bad));
  const r = q.receiveOnce(() => {}, { now: 100 });
  assert.equal(r.status, 'rejected');
  assert.equal(fs.readdirSync(q.quarantine).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(q._ackPath('q_bad'), 'utf8')).status, 'rejected');
});

test('R8-7: corrupt ACK is detected (E_STORAGE + quarantine copy), never treated as missing', () => {
  const q = mk(); const msg = q.enqueue(ev('e-ack-corrupt'));
  fs.writeFileSync(q._ackPath(msg.messageId), '{not valid json');
  let calls = 0;
  assert.throws(() => q.receiveOnce(() => { calls++; }, { now: 100 }), e => e.code === 'E_STORAGE');
  assert.equal(calls, 0);
  assert.ok(fs.readdirSync(q.quarantine).some(f => f.startsWith('ack-')));
  assert.throws(() => q.pollAcks(100), e => e.code === 'E_STORAGE');
});

test('R8-8: quarantine persistence failure keeps receiver cursor blocked and exposes E_STORAGE', () => {
  const q = mk();
  fs.writeFileSync(path.join(q.outbox, '000000000001-bad.json'), '{not json');
  const orig = q._quarantineRaw.bind(q);
  q._quarantineRaw = () => { const e = new Error('quarantine disk full'); e.code = 'E_STORAGE'; throw e; };
  assert.throws(() => q.receiveOnce(() => {}, { now: 100 }), e => e.code === 'E_STORAGE');
  assert.equal(fs.existsSync(q.receiverFile), false); // cursor never advanced
  assert.equal(fs.existsSync(path.join(q.outbox, '000000000001-bad.json')), true);
  q._quarantineRaw = orig;
  assert.equal(q.receiveOnce(() => {}, { now: 101 }).status, 'rejected');
  assert.equal(JSON.parse(fs.readFileSync(q.receiverFile, 'utf8')).lastSeq, 1);
  assert.equal(fs.readdirSync(q.quarantine).length, 1);
});

test('R8-9: processed dedupe key is scoped by characterId + consumerId + eventId', () => {
  const q = mk(); let calls = 0;
  q.enqueue({ ...ev('e-pkey'), characterId: 'xiyue' });
  q.enqueue({ ...ev('e-pkey'), characterId: 'luna' });
  q.enqueue({ ...ev('e-pkey'), characterId: 'xiyue' });
  q.enqueue({ ...ev('e-pkey'), characterId: 'xiyue' });
  assert.equal(q.receiveOnce(() => { calls++; }, { consumerId: 'c1', now: 1 }).status, 'processed');
  assert.equal(q.receiveOnce(() => { calls++; }, { consumerId: 'c1', now: 2 }).status, 'processed'); // different character
  assert.equal(q.receiveOnce(() => { calls++; }, { consumerId: 'c1', now: 3 }).status, 'duplicate'); // same char+consumer+event
  assert.equal(q.receiveOnce(() => { calls++; }, { consumerId: 'c2', now: 4 }).status, 'processed'); // different consumer
  assert.equal(calls, 3);
  const rs = JSON.parse(fs.readFileSync(q.receiverFile, 'utf8'));
  const keys = Object.keys(rs.processed);
  assert.ok(keys.some(k => k.includes('"xiyue"') && k.includes('"c1"')));
  assert.ok(keys.some(k => k.includes('"luna"') && k.includes('"c1"')));
  assert.ok(keys.some(k => k.includes('"xiyue"') && k.includes('"c2"')));
});

test('R8b-1: ACK schema validates enum/version/ackedAt/status-required fields; unknown status -> E_STORAGE', () => {
  const q = mk(); const msg = q.enqueue(ev('e-ack-schema'));
  const base = { protocolVersion: '1.0', messageId: msg.messageId, eventId: msg.eventId, ackedAt: Date.now() };
  fs.writeFileSync(q._ackPath(msg.messageId), JSON.stringify({ ...base, status: 'unknown' }));
  assert.throws(() => q.pollAcks(100), e => e.code === 'E_STORAGE');
  assert.throws(() => q.receiveOnce(() => {}, { now: 100 }), e => e.code === 'E_STORAGE');
  assert.ok(fs.readdirSync(q.quarantine).some(f => f.startsWith('ack-')));

  fs.writeFileSync(q._ackPath(msg.messageId), JSON.stringify({ ...base, status: 'error' })); // missing retryable
  assert.throws(() => q.pollAcks(100), e => e.code === 'E_STORAGE');
  fs.writeFileSync(q._ackPath(msg.messageId), JSON.stringify({ ...base, status: 'processed', protocolVersion: '2.0' }));
  assert.throws(() => q.pollAcks(100), e => e.code === 'E_STORAGE');
  fs.writeFileSync(q._ackPath(msg.messageId), JSON.stringify({ ...base, status: 'processed', ackedAt: 'not-a-number' }));
  assert.throws(() => q.pollAcks(100), e => e.code === 'E_STORAGE');
  fs.writeFileSync(q._ackPath(msg.messageId), JSON.stringify({ ...base, status: 'processed' }));
  assert.equal(q.pollAcks(100)[0].status, 'DONE'); // valid ACK still accepted
});

test('R8b-2: outbox read failure -> E_STORAGE, cursor unchanged, no empty quarantine write; retry succeeds', () => {
  const q = mk(); q.enqueue(ev('e-read-fail')); const entry = q._messageFiles()[0];
  const orig = fs.readFileSync; let fail = true;
  fs.readFileSync = function (p, ...a) { if (fail && path.resolve(String(p)) === path.resolve(entry.path)) { fail = false; const e = new Error('EIO'); e.code = 'EIO'; throw e; } return orig.call(fs, p, ...a); };
  let calls = 0;
  try { assert.throws(() => q.receiveOnce(() => { calls++; }, { now: 100 }), e => e.code === 'E_STORAGE'); }
  finally { fs.readFileSync = orig; }
  assert.equal(calls, 0);
  assert.equal(fs.existsSync(q.receiverFile), false); // no cursor advance
  assert.equal(fs.existsSync(entry.path), true); // original outbox still there
  assert.equal(fs.readdirSync(q.quarantine).length, 0); // no empty quarantine entry
  assert.equal(q.receiveOnce(() => { calls++; }, { now: 101 }).status, 'processed'); assert.equal(calls, 1);
});

test('R8b-3: JSON parse failure preserves original bytes in quarantine before advancing cursor', () => {
  const q = mk();
  const raw = Buffer.from([0x7b, 0xff, 0xfe, 0x00, 0x7d]); // invalid JSON and invalid UTF-8 bytes
  const name = '000000000001-bad-json.json';
  fs.writeFileSync(path.join(q.outbox, name), raw);
  const r = q.receiveOnce(() => {}, { now: 100 });
  assert.equal(r.status, 'rejected'); assert.equal(r.reason, 'invalid_json');
  const qbuf = fs.readFileSync(path.join(q.quarantine, name));
  assert.equal(qbuf.equals(raw), true); // exact original bytes
  assert.equal(JSON.parse(fs.readFileSync(q.receiverFile, 'utf8')).lastSeq, 1);
});

test('R8c: quarantine directory fsync failure -> E_STORAGE, cursor blocked, outbox intact; retry recovers', () => {
  const q = mk();
  const raw = Buffer.from('{not valid json');
  const name = '000000000001-dir-fsync.json';
  const msgPath = path.join(q.outbox, name);
  fs.writeFileSync(msgPath, raw);
  const origFsync = fs.fsyncSync;
  const quarantineReal = fs.realpathSync(q.quarantine);
  let fileFsyncs = 0, dirFsyncs = 0, injected = 0, injectedPath = null;
  fs.fsyncSync = function (fd) {
    const st = fs.fstatSync(fd);
    if (!st.isDirectory()) {
      fileFsyncs++; // temp-file fsync must proceed normally
      return origFsync.call(fs, fd);
    }
    dirFsyncs++;
    let pathOfFd;
    try { pathOfFd = path.resolve(fs.readlinkSync(`/proc/self/fd/${fd}`)); }
    catch (e) { throw new Error('cannot resolve directory fd path: ' + (e && e.message || e)); }
    if (pathOfFd === quarantineReal && injected === 0) {
      injected++; injectedPath = pathOfFd;
      const e = new Error('EIO directory fsync'); e.code = 'EIO'; throw e;
    }
    return origFsync.call(fs, fd);
  };
  try { assert.throws(() => q.receiveOnce(() => {}, { now: 100 }), e => e.code === 'E_STORAGE'); }
  finally { fs.fsyncSync = origFsync; }
  assert.ok(fileFsyncs >= 1, 'temp-file fsync ran before directory fsync');
  assert.equal(dirFsyncs, 1, 'the injected fsync was a directory fd, not a temp file');
  assert.equal(injected, 1, 'injected exactly once on the quarantine directory');
  assert.equal(injectedPath, quarantineReal, 'injected fsync path must be the quarantine directory');
  assert.equal(fs.existsSync(q.receiverFile), false); // cursor not advanced
  assert.equal(fs.readFileSync(msgPath).equals(raw), true); // original outbox unchanged
  const r = q.receiveOnce(() => {}, { now: 101 });
  assert.equal(r.status, 'rejected'); assert.equal(r.reason, 'invalid_json');
  assert.equal(JSON.parse(fs.readFileSync(q.receiverFile, 'utf8')).lastSeq, 1);
  assert.equal(fs.readFileSync(path.join(q.quarantine, name)).equals(raw), true);
});
