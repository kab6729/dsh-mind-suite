// Node-side reference implementation of the DSH Mind Suite bridge event queue (B5/R6).
// Business messages are immutable; delivery metadata lives only in state-sender.json.
// The Android(Kotlin) implementation is NOT present in this repo.
// Delivery is at-least-once; handlers receive a stable per-event idempotencyKey.
// Exactly-once is NOT claimed: business side effects and event dedupe are only atomic
// if the handler commits both in one transaction boundary.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

const PROTOCOL_VERSION = '1.0';
const ACK_STATUSES = new Set(['processed', 'duplicate', 'rejected', 'unsupported_version', 'error']);
function nowMs() { return Date.now(); }
function bridgeErr(code, message, details) { const e = new Error(message || code); e.code = code; e.details = details; return e; }
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function isPlainObject(v) { return v && typeof v === 'object' && !Array.isArray(v); }

export class BridgeQueue {
  constructor({ dshHome, direction = 'android-to-dsh', maxAttempts = 10, ackGraceMs = 24 * 60 * 60 * 1000, retryBaseMs = 1000, ackTimeoutMs = 30000, lockTimeoutMs = 10000 } = {}) {
    if (!dshHome) throw bridgeErr('E_VALIDATION', 'dshHome required');
    this.direction = direction; this.maxAttempts = maxAttempts; this.ackGraceMs = ackGraceMs;
    this.retryBaseMs = retryBaseMs; this.ackTimeoutMs = ackTimeoutMs; this.lockTimeoutMs = lockTimeoutMs;
    this.base = path.join(dshHome, 'bridge', 'events', direction);
    for (const d of ['outbox', 'ack', 'deadletter', 'quarantine']) fs.mkdirSync(path.join(this.base, d), { recursive: true });
    this.outbox = path.join(this.base, 'outbox'); this.ack = path.join(this.base, 'ack');
    this.deadletter = path.join(this.base, 'deadletter'); this.quarantine = path.join(this.base, 'quarantine');
    this.senderFile = path.join(this.base, 'state-sender.json');
    this.receiverFile = path.join(this.base, 'state-receiver.json');
    this.lockFile = path.join(this.base, 'queue.lock');
  }
  _procStart(pid) { try { const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); const i = s.lastIndexOf(')'); if (i < 0) return null; return s.slice(i + 2).trim().split(/\s+/)[19] || null; } catch { return null; } }
  _pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); } }
  _lockInfo() { try { return JSON.parse(fs.readFileSync(this.lockFile, 'utf8')); } catch { return null; } }
  _withLock(fn) {
    const token = randomUUID(); const pid = process.pid; const host = os.hostname(); const procStart = this._procStart(pid);
    const hold = { pid, host, token, procStart, createdAt: nowMs() }; const deadline = Date.now() + this.lockTimeoutMs; let fd = null;
    while (true) {
      try { fd = fs.openSync(this.lockFile, 'wx', 0o600); fs.writeSync(fd, JSON.stringify(hold)); fs.fsyncSync(fd); fs.closeSync(fd); fd = null; break; }
      catch (e) {
        if (fd !== null) { try { fs.closeSync(fd); } catch {} fd = null; }
        if (!e || e.code !== 'EEXIST') throw e;
        const info = this._lockInfo(); let stale = false;
        if (info && info.host === host && Number.isInteger(info.pid)) {
          if (info.pid !== pid) {
            if (!this._pidAlive(info.pid)) stale = true;
            else if (info.procStart) { const cur = this._procStart(info.pid); if (cur && cur !== info.procStart) stale = true; }
          }
        } else if (!info) { try { const st = fs.statSync(this.lockFile); if (Date.now() - st.mtimeMs > 60000) stale = true; } catch {} }
        else if (Date.now() - Number(info.createdAt || 0) > 300000) stale = true;
        if (stale) { const cur = this._lockInfo(); if (!cur || (info && cur.token === info.token) || (!info && fs.existsSync(this.lockFile))) { try { fs.unlinkSync(this.lockFile); } catch {} } continue; }
        if (Date.now() >= deadline) throw bridgeErr('E_LOCK_TIMEOUT', 'bridge queue lock timeout');
        sleepSync(10);
      }
    }
    try { return fn(); } finally { const cur = this._lockInfo(); if (cur && cur.token === token) { try { fs.unlinkSync(this.lockFile); } catch {} } }
  }
  _atomicWrite(file, obj) {
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID();
    const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(fd, JSON.stringify(obj)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
  }
  _atomicWriteText(file, text) { const tmp = file + '.tmp-' + process.pid + '-' + randomUUID(); const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(tmp, file); try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {} }
  _atomicWriteBytes(file, buf) {
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID();
    const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    let dfd;
    try {
      dfd = fs.openSync(path.dirname(file), 'r');
      fs.fsyncSync(dfd); // R8c: directory fsync failure must NOT be swallowed
    } catch (e) {
      throw bridgeErr('E_STORAGE', 'directory fsync failed: ' + (e && e.message || e));
    } finally {
      if (dfd !== undefined) { try { fs.closeSync(dfd); } catch {} }
    }
  }
  _loadSender() {
    if (!fs.existsSync(this.senderFile)) return { nextSeq: 1, delivery: {} };
    let st; try { st = JSON.parse(fs.readFileSync(this.senderFile, 'utf8')); } catch { throw bridgeErr('E_STORAGE', 'state-sender.json is corrupt'); }
    if (!isPlainObject(st) || !Number.isInteger(st.nextSeq) || st.nextSeq < 1 || !isPlainObject(st.delivery)) throw bridgeErr('E_STORAGE', 'state-sender.json has invalid shape');
    for (const [id, d] of Object.entries(st.delivery)) {
      if (!isPlainObject(d) || !Number.isInteger(d.seq) || !['PENDING','DEAD'].includes(d.status) || !Number.isInteger(d.attempt) || d.attempt < 1 || !Number.isFinite(d.nextRetryAt) || !Number.isFinite(d.createdAt)) throw bridgeErr('E_STORAGE', 'state-sender delivery corrupt: ' + id);
    }
    return st;
  }
  _loadReceiver() {
    if (!fs.existsSync(this.receiverFile)) return { lastSeq: 0, processed: {} };
    let st; try { st = JSON.parse(fs.readFileSync(this.receiverFile, 'utf8')); } catch { throw bridgeErr('E_STORAGE', 'state-receiver.json is corrupt'); }
    if (!isPlainObject(st) || !Number.isInteger(st.lastSeq) || st.lastSeq < 0 || !isPlainObject(st.processed)) throw bridgeErr('E_STORAGE', 'state-receiver.json has invalid shape');
    return st;
  }
  _saveSender(st) { this._atomicWrite(this.senderFile, st); }
  _saveReceiver(st) { this._atomicWrite(this.receiverFile, st); }
  _messageFiles() {
    const list = [];
    for (const f of fs.readdirSync(this.outbox)) { const m = /^(\d{12})-(.+)\.json$/.exec(f); if (!m) continue; list.push({ seq: Number(m[1]), messageId: m[2], file: f, path: path.join(this.outbox, f) }); }
    return list.sort((a, b) => a.seq - b.seq || a.file.localeCompare(b.file));
  }
  _findMessage(seq, messageId) { const file = `${String(seq).padStart(12, '0')}-${messageId}.json`; const p = path.join(this.outbox, file); return fs.existsSync(p) ? p : null; }
  _ackPath(messageId) { return path.join(this.ack, messageId + '.json'); }
  _backoff(attempt) { return Math.min(60000, this.retryBaseMs * 2 ** Math.max(0, Math.min(attempt - 1, 6))); }
  _validateMessageForSend(a) {
    if (!isPlainObject(a)) throw bridgeErr('E_VALIDATION', 'event required');
    for (const k of ['eventId','characterId','entryId','type']) if (typeof a[k] !== 'string' || !a[k]) throw bridgeErr('E_VALIDATION', 'missing field: ' + k);
    if (a.payload !== undefined && !isPlainObject(a.payload)) throw bridgeErr('E_VALIDATION', 'payload must be an object');
    if (a.occurredAt !== undefined && !Number.isFinite(a.occurredAt)) throw bridgeErr('E_VALIDATION', 'occurredAt must be a number');
    if (a.schemaVersion !== undefined) throw bridgeErr('E_VALIDATION', 'unexpected field');
  }
  enqueue(args) {
    this._validateMessageForSend(args);
    return this._withLock(() => {
      const st = this._loadSender(); this._recoverOrphansLocked(st);
      const seq = st.nextSeq; const messageId = 'q_' + randomUUID();
      const msg = { protocolVersion: args.protocolVersion || PROTOCOL_VERSION, messageId, eventId: args.eventId, characterId: args.characterId, entryId: args.entryId, ...(args.sessionId ? { sessionId: args.sessionId } : {}), type: args.type, occurredAt: args.occurredAt ?? nowMs(), payload: args.payload || {}, createdAt: nowMs() };
      const file = `${String(seq).padStart(12, '0')}-${messageId}.json`;
      this._atomicWrite(path.join(this.outbox, file), msg);
      // crash between the two writes is recoverable by _recoverOrphansLocked()
      st.nextSeq = seq + 1; const now = nowMs();
      st.delivery[messageId] = { seq, status: 'PENDING', attempt: 1, nextRetryAt: 0, createdAt: now, lastAttemptAt: now, handledErrorAckAt: null };
      this._saveSender(st);
      return msg;
    });
  }
  _recoverOrphansLocked(st) {
    const changed = []; const files = this._messageFiles(); const seenIds = new Set();
    let maxSeq = 0;
    for (const f of files) {
      maxSeq = Math.max(maxSeq, f.seq); seenIds.add(f.messageId);
      if (!st.delivery[f.messageId]) {
        let createdAt = Date.now(); try { const m = JSON.parse(fs.readFileSync(f.path, 'utf8')); if (Number.isFinite(m.createdAt)) createdAt = m.createdAt; } catch {}
        st.delivery[f.messageId] = { seq: f.seq, status: 'PENDING', attempt: 1, nextRetryAt: 0, createdAt, lastAttemptAt: Date.now(), handledErrorAckAt: null };
        changed.push({ messageId: f.messageId, recovered: 'orphan_outbox' });
      }
    }
    for (const [id, d] of Object.entries(st.delivery)) {
      if (d.status !== 'PENDING') continue;
      if (!this._findMessage(d.seq, id)) {
        const ack = this._readAck(id);
        if (ack && (ack.status === 'processed' || ack.status === 'duplicate')) { delete st.delivery[id]; changed.push({ messageId: id, recovered: 'delivery_already_done' }); }
        else { d.status = 'DEAD'; d.deadReason = 'missing_outbox'; changed.push({ messageId: id, recovered: 'missing_outbox_dead' }); }
      }
    }
    if (st.nextSeq <= maxSeq) st.nextSeq = maxSeq + 1;
    return changed;
  }
  recover() { return this._withLock(() => { const st = this._loadSender(); const changed = this._recoverOrphansLocked(st); if (changed.length) this._saveSender(st); return { changed }; }); }
  _quarantineAck(messageId, raw) {
    try { this._atomicWriteText(path.join(this.quarantine, `ack-${messageId}-${randomUUID()}.json`), raw ?? ''); }
    catch { /* original corrupt ACK remains; error below reports it */ }
  }
  _ackInfo(messageId) {
    const p = this._ackPath(messageId);
    if (!fs.existsSync(p)) return { exists: false, ack: null };
    let raw; try { raw = fs.readFileSync(p, 'utf8'); } catch { throw bridgeErr('E_STORAGE', 'ACK file unreadable: ' + messageId); }
    let ack; try { ack = JSON.parse(raw); } catch { this._quarantineAck(messageId, raw); throw bridgeErr('E_STORAGE', 'ACK file is corrupt (quarantined copy created): ' + messageId); }
    const shapeOk = isPlainObject(ack)
      && typeof ack.protocolVersion === 'string' && ack.protocolVersion === '1.0'
      && typeof ack.messageId === 'string' && ack.messageId === messageId
      && typeof ack.status === 'string' && ACK_STATUSES.has(ack.status)
      && Number.isFinite(ack.ackedAt)
      && (ack.eventId === undefined || ack.eventId === null || typeof ack.eventId === 'string')
      && (ack.code === undefined || ack.code === null || typeof ack.code === 'string')
      && (ack.detail === undefined || ack.detail === null || typeof ack.detail === 'string')
      && (ack.status !== 'error' || typeof ack.retryable === 'boolean');
    if (!shapeOk) { this._quarantineAck(messageId, raw); throw bridgeErr('E_STORAGE', 'ACK file has invalid shape/status (quarantined copy created): ' + messageId); }
    return { exists: true, ack };
  }
  _readAck(messageId) { return this._ackInfo(messageId).ack; }
  _messageVerdict(msg) {
    if (!isPlainObject(msg)) return 'rejected';
    if (msg.protocolVersion !== PROTOCOL_VERSION) return 'unsupported_version';
    for (const k of ['messageId','eventId','characterId','entryId','type']) if (typeof msg[k] !== 'string' || !msg[k]) return 'rejected';
    if (!Number.isFinite(msg.occurredAt) || !Number.isFinite(msg.createdAt) || !isPlainObject(msg.payload)) return 'rejected';
    return 'ok';
  }
  _pkey(consumerId, msg) { return JSON.stringify([msg.characterId, consumerId, msg.eventId]); }
  _writeAck(messageId, eventId, status, extra = {}, ackedAt = nowMs()) { this._atomicWrite(this._ackPath(messageId), { protocolVersion: PROTOCOL_VERSION, messageId, eventId, status, ackedAt, ...extra }); }
  pollAcks(now = nowMs()) {
    return this._withLock(() => {
      const st = this._loadSender(); const changed = [];
      for (const [messageId, d] of Object.entries(st.delivery)) {
        const ack = this._readAck(messageId); if (!ack) continue; const msgPath = this._findMessage(d.seq, messageId);
        if (ack.status === 'processed' || ack.status === 'duplicate') {
          if (msgPath) { fs.unlinkSync(msgPath); } delete st.delivery[messageId]; changed.push({ messageId, status: 'DONE' });
        } else if (ack.status === 'rejected' || ack.status === 'unsupported_version') {
          if (msgPath) fs.renameSync(msgPath, path.join(this.deadletter, path.basename(msgPath)));
          d.status = 'DEAD'; d.deadReason = ack.status; changed.push({ messageId, status: 'DEAD', reason: ack.status });
        } else if (ack.status === 'error') {
          if (d.handledErrorAckAt === ack.ackedAt) continue;
          d.handledErrorAckAt = ack.ackedAt;
          if (ack.retryable === false) { if (msgPath) fs.renameSync(msgPath, path.join(this.deadletter, path.basename(msgPath))); d.status = 'DEAD'; d.deadReason = ack.code || 'non_retryable'; changed.push({ messageId, status: 'DEAD' }); continue; }
          if (d.attempt >= this.maxAttempts) { if (msgPath) fs.renameSync(msgPath, path.join(this.deadletter, path.basename(msgPath))); d.status = 'DEAD'; d.deadReason = 'max_attempts'; changed.push({ messageId, status: 'DEAD', reason: 'max_attempts' }); }
          else { d.attempt++; d.nextRetryAt = now + this._backoff(d.attempt); d.lastAttemptAt = now; changed.push({ messageId, status: 'PENDING', attempt: d.attempt, nextRetryAt: d.nextRetryAt }); }
        }
      }
      this._saveSender(st); return changed;
    });
  }
  tick(now = nowMs()) {
    return this._withLock(() => {
      const st = this._loadSender(); const changed = [];
      for (const [messageId, d] of Object.entries(st.delivery)) {
        if (d.status !== 'PENDING') continue; const msgPath = this._findMessage(d.seq, messageId); if (!msgPath) continue; if (this._readAck(messageId)) continue;
        const dueAt = Math.max(d.nextRetryAt, d.lastAttemptAt + this.ackTimeoutMs); if (now < dueAt) continue;
        if (d.attempt >= this.maxAttempts) { fs.renameSync(msgPath, path.join(this.deadletter, path.basename(msgPath))); d.status = 'DEAD'; d.deadReason = 'max_attempts'; changed.push({ messageId, status: 'DEAD', reason: 'max_attempts' }); }
        else { d.attempt++; d.nextRetryAt = now + this._backoff(d.attempt); d.lastAttemptAt = now; changed.push({ messageId, status: 'PENDING', attempt: d.attempt, nextRetryAt: d.nextRetryAt }); }
      }
      this._saveSender(st); return changed;
    });
  }
  receiveOnce(handler, { consumerId = 'consumer', now = nowMs() } = {}) {
    return this._withLock(() => {
      const rs = this._loadReceiver(); const st = this._loadSender(); const messages = this._messageFiles(); const next = messages.find(m => m.seq > rs.lastSeq); if (!next) return { status: 'idle' };
      let rawBuf; try { rawBuf = fs.readFileSync(next.path); }
      catch (e) { throw bridgeErr('E_STORAGE', 'outbox message unreadable: ' + next.file); }
      let msg; try { msg = JSON.parse(rawBuf.toString('utf8')); }
      catch { this._quarantineRaw(next, rawBuf); rs.lastSeq = next.seq; this._saveReceiver(rs); return { status: 'rejected', reason: 'invalid_json' }; }
      const existedAck = msg && typeof msg.messageId === 'string' ? this._readAck(msg.messageId) : null;
      if (existedAck && (existedAck.status === 'processed' || existedAck.status === 'duplicate')) {
        if (msg.eventId) rs.processed[this._pkey(consumerId, msg)] = { messageId: msg.messageId, at: nowMs() };
        rs.lastSeq = next.seq; this._saveReceiver(rs); return { status: 'processed', recovered: true, messageId: msg.messageId };
      }
      if (existedAck && (existedAck.status === 'rejected' || existedAck.status === 'unsupported_version')) { rs.lastSeq = next.seq; this._saveReceiver(rs); return { status: 'rejected', recovered: true }; }
      const d = msg && typeof msg.messageId === 'string' ? st.delivery[msg.messageId] : null;
      if (d && d.attempt > 1 && d.nextRetryAt > now) return { status: 'wait' };
      if (existedAck && existedAck.status === 'error' && existedAck.retryable === false) { this._ackAndAdvance(rs, next, msg, 'rejected'); return { status: 'rejected' }; }
      const verdict = this._messageVerdict(msg);
      if (verdict === 'ok' && rs.processed[this._pkey(consumerId, msg)]) { this._writeAck(msg.messageId, msg.eventId, 'duplicate', {}, now); rs.lastSeq = next.seq; this._saveReceiver(rs); return { status: 'duplicate' }; }
      if (verdict !== 'ok') {
        this._quarantineRaw(next, rawBuf); // if this fails, cursor is NOT advanced (R8 item 8)
        if (isPlainObject(msg) && typeof msg.messageId === 'string' && msg.messageId) { this._writeAck(msg.messageId, msg.eventId || null, verdict === 'unsupported_version' ? 'unsupported_version' : 'rejected', {}, now); }
        rs.lastSeq = next.seq; this._saveReceiver(rs); return { status: 'rejected', reason: verdict };
      }
      const idempotencyKey = `evt:${msg.characterId}:${consumerId}:${msg.eventId}:1`;
      try { handler(msg, { consumerId, idempotencyKey }); }
      catch (e) {
        if (e && e.retryable === true) {
          this._writeAck(msg.messageId, msg.eventId, 'error', { retryable: true, code: e.code || 'E_RETRYABLE', detail: String(e.message || e).slice(0, 200) }, now);
          return { status: 'retry', idempotencyKey };
        }
        this._writeAck(msg.messageId, msg.eventId, 'error', { retryable: false, code: e && e.code || 'E_VALIDATION', detail: String(e && e.message || e).slice(0, 200) }, now);
        rs.lastSeq = next.seq; this._saveReceiver(rs); return { status: 'rejected' };
      }
      // Order: ACK first, then receiver cursor/processed. Crash between is recovered by the existedAck branch.
      this._writeAck(msg.messageId, msg.eventId, 'processed', {}, now);
      rs.lastSeq = next.seq; rs.processed[this._pkey(consumerId, msg)] = { messageId: msg.messageId, at: nowMs() }; this._saveReceiver(rs);
      return { status: 'processed', messageId: msg.messageId, idempotencyKey };
    });
  }
  _ackAndAdvance(rs, entry, msg, status) { if (msg && msg.messageId) this._writeAck(msg.messageId, msg.eventId || null, status, {}, nowMs()); rs.lastSeq = entry.seq; this._saveReceiver(rs); }
  _quarantineRaw(entry, raw) {
    try {
      const target = path.join(this.quarantine, entry.file);
      if (Buffer.isBuffer(raw)) this._atomicWriteBytes(target, raw);
      else this._atomicWriteText(target, raw ?? '');
    } catch (e) { throw bridgeErr('E_STORAGE', 'quarantine persistence failed: ' + (e && e.message || e)); }
  }
  cleanupAcks(now = nowMs()) {
    return this._withLock(() => {
      const st = this._loadSender(); const removed = [];
      for (const f of fs.readdirSync(this.ack)) {
        if (!f.endsWith('.json')) continue; const messageId = f.slice(0, -5);
        this._ackInfo(messageId); // corrupt ACK -> E_STORAGE (quarantined), never treated as missing
        const inSender = Object.values(st.delivery).some(d => d.status === 'PENDING' && this._findMessage(d.seq, messageId));
        const p = path.join(this.ack, f); const age = now - fs.statSync(p).mtimeMs;
        if (!inSender && age > this.ackGraceMs) { fs.unlinkSync(p); removed.push(f); }
      }
      return removed;
    });
  }
}

export { PROTOCOL_VERSION };
