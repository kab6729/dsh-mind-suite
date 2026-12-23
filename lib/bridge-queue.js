// Node-side reference implementation of the DSH Mind Suite bridge event queue
// (B5). Business messages are immutable; delivery metadata lives in state-sender.json.
// The Android(Kotlin) side is not in this repo, but follows the same on-disk contract.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

const PROTOCOL_VERSION = '1.0';
function sha256(s) { return createHash('sha256').update(s).digest('hex'); }
function nowMs() { return Date.now(); }

export class BridgeQueue {
  constructor({ dshHome, direction = 'android-to-dsh', maxAttempts = 10, ackGraceMs = 24 * 60 * 60 * 1000 } = {}) {
    this.direction = direction;
    this.maxAttempts = maxAttempts;
    this.ackGraceMs = ackGraceMs;
    this.base = path.join(dshHome, 'bridge', 'events', direction);
    for (const d of ['outbox', 'ack', 'deadletter', 'quarantine']) fs.mkdirSync(path.join(this.base, d), { recursive: true });
    this.outbox = path.join(this.base, 'outbox'); this.ack = path.join(this.base, 'ack');
    this.deadletter = path.join(this.base, 'deadletter'); this.quarantine = path.join(this.base, 'quarantine');
    this.senderFile = path.join(this.base, 'state-sender.json');
    this.receiverFile = path.join(this.base, 'state-receiver.json');
  }
  _atomicWrite(file, obj) {
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID();
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify(obj)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
  }
  _atomicWriteText(file, text) {
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID();
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  }
  _readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return structuredClone(fallback); } }
  _sender() { return this._readJson(this.senderFile, { nextSeq: 1, delivery: {} }); }
  _receiver() { return this._readJson(this.receiverFile, { lastSeq: 0, processed: {} }); }
  _messages() {
    const list = [];
    for (const f of fs.readdirSync(this.outbox)) {
      const m = /^(\d{12})-(.+)\.json$/.exec(f); if (!m) continue;
      list.push({ seq: Number(m[1]), file: f, path: path.join(this.outbox, f) });
    }
    list.sort((a, b) => a.seq - b.seq || a.file.localeCompare(b.file));
    return list;
  }
  _ackPath(messageId) { return path.join(this.ack, messageId + '.json'); }
  enqueue({ eventId, characterId, entryId, sessionId, type, occurredAt, payload = {}, protocolVersion = PROTOCOL_VERSION } = {}) {
    for (const k of ['eventId','characterId','entryId','type']) if (!arguments[0] || !arguments[0][k]) throw Object.assign(new Error('missing field: ' + k), { code: 'E_VALIDATION' });
    const st = this._sender(); const seq = st.nextSeq; const messageId = 'q_' + randomUUID();
    const msg = { protocolVersion, messageId, eventId, characterId, entryId, ...(sessionId ? { sessionId } : {}), type, occurredAt: occurredAt ?? nowMs(), payload, createdAt: nowMs() };
    const file = `${String(seq).padStart(12, '0')}-${messageId}.json`;
    this._atomicWrite(path.join(this.outbox, file), msg);
    st.nextSeq = seq + 1; st.delivery[messageId] = { seq, status: 'PENDING', attempt: 0, nextRetryAt: 0, createdAt: msg.createdAt };
    this._atomicWrite(this.senderFile, st);
    return msg;
  }
  pollAcks() {
    const st = this._sender(); const changed = [];
    for (const [messageId, d] of Object.entries(st.delivery)) {
      const ack = this._readJson(this._ackPath(messageId), null); if (!ack) continue;
      const msgPath = this._findMessagePath(d.seq, messageId);
      if (ack.status === 'processed' || ack.status === 'duplicate') {
        if (msgPath) fs.unlinkSync(msgPath); delete st.delivery[messageId]; changed.push({ messageId, status: 'DONE' });
      } else if (ack.status === 'rejected' || ack.status === 'unsupported_version') {
        if (msgPath) fs.renameSync(msgPath, path.join(this.deadletter, path.basename(msgPath)));
        d.status = 'DEAD'; d.deadReason = ack.status; changed.push({ messageId, status: 'DEAD', reason: ack.status });
      } else { // retryable error
        d.attempt = (d.attempt || 0) + 1;
        if (d.attempt >= this.maxAttempts) {
          if (msgPath) fs.renameSync(msgPath, path.join(this.deadletter, path.basename(msgPath)));
          d.status = 'DEAD'; d.deadReason = 'max_attempts';
        } else { d.nextRetryAt = nowMs() + Math.min(60000, 1000 * 2 ** Math.min(d.attempt, 6)); }
        changed.push({ messageId, attempt: d.attempt, status: d.status || 'PENDING' });
      }
    }
    this._atomicWrite(this.senderFile, st);
    return changed;
  }
  _findMessagePath(seq, messageId) {
    const file = `${String(seq).padStart(12, '0')}-${messageId}.json`;
    const p = path.join(this.outbox, file); return fs.existsSync(p) ? p : null;
  }
  receiveOnce(handler, { consumerId = 'consumer' } = {}) {
    const rs = this._receiver(); const messages = this._messages();
    const next = messages.find(m => m.seq > rs.lastSeq); if (!next) return { status: 'idle' };
    let msg; try { msg = JSON.parse(fs.readFileSync(next.path, 'utf8')); } catch { this._quarantineAndAck(next, 'rejected', 'invalid_json'); rs.lastSeq = next.seq; this._atomicWrite(this.receiverFile, rs); return { status: 'rejected' }; }
    const valid = msg && msg.protocolVersion === PROTOCOL_VERSION && typeof msg.messageId === 'string' && typeof msg.eventId === 'string' && typeof msg.type === 'string';
    if (!valid) { this._quarantineAndAck(next, 'unsupported_version', 'invalid_or_unsupported'); rs.lastSeq = next.seq; this._atomicWrite(this.receiverFile, rs); return { status: 'rejected' }; }
    if (rs.processed[msg.eventId]) { this._atomicWrite(this._ackPath(msg.messageId), { protocolVersion: PROTOCOL_VERSION, messageId: msg.messageId, eventId: msg.eventId, status: 'duplicate', ackedAt: nowMs() }); rs.lastSeq = next.seq; this._atomicWrite(this.receiverFile, rs); return { status: 'duplicate' }; }
    try {
      handler(msg, { consumerId });
    } catch (e) {
      if (e && e.retryable === true) return { status: 'retry', error: e.message || String(e) }; // head-of-line blocking
      this._atomicWrite(this._ackPath(msg.messageId), { protocolVersion: PROTOCOL_VERSION, messageId: msg.messageId, eventId: msg.eventId, status: 'rejected', code: e && e.code || 'E_VALIDATION', ackedAt: nowMs(), detail: String(e && e.message || e).slice(0, 200) });
      rs.lastSeq = next.seq; this._atomicWrite(this.receiverFile, rs); return { status: 'rejected' };
    }
    this._atomicWrite(this._ackPath(msg.messageId), { protocolVersion: PROTOCOL_VERSION, messageId: msg.messageId, eventId: msg.eventId, status: 'processed', ackedAt: nowMs() });
    rs.lastSeq = next.seq; rs.processed[msg.eventId] = { messageId: msg.messageId, at: nowMs() }; this._atomicWrite(this.receiverFile, rs);
    return { status: 'processed', messageId: msg.messageId };
  }
  _quarantineAndAck(entry, status, detail) {
    try { const raw = fs.readFileSync(entry.path, 'utf8'); const name = path.basename(entry.path); this._atomicWriteText(path.join(this.quarantine, name), raw); } catch {}
    const msg = (() => { try { return JSON.parse(fs.readFileSync(entry.path, 'utf8')); } catch { return null; } })();
    if (msg && msg.messageId) this._atomicWrite(this._ackPath(msg.messageId), { protocolVersion: PROTOCOL_VERSION, messageId: msg.messageId, eventId: msg.eventId || null, status, ackedAt: nowMs(), detail: detail || null });
  }
  cleanupAcks(now = nowMs()) {
    const removed = [];
    for (const f of fs.readdirSync(this.ack)) {
      if (!f.endsWith('.json')) continue; const messageId = f.slice(0, -5); const st = this._sender();
      const stillInOutbox = Object.values(st.delivery).some(d => d.status === 'PENDING' && this._findMessagePath(d.seq, messageId));
      const p = path.join(this.ack, f); const age = now - fs.statSync(p).mtimeMs;
      if (!stillInOutbox && age > this.ackGraceMs) { fs.unlinkSync(p); removed.push(f); }
    }
    return removed;
  }
}

export { PROTOCOL_VERSION };
