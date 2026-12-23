import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('bridge: retryable failure blocks cursor (head-of-line); next success continues', () => {
  const q = mk(); const msg = q.enqueue(ev('e3'));
  let first = true;
  const out = q.receiveOnce(() => { if (first) { first = false; const e = new Error('busy'); e.retryable = true; throw e; } });
  assert.equal(out.status, 'retry'); assert.equal(q._receiver().lastSeq, 0);
  assert.ok(!fs.existsSync(q._ackPath(msg.messageId)));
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
