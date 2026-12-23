// DSH Mind Suite — MemoryService (M1 contract implementation, standalone)
// Storage: $DSH_HOME/mind/v2/config.json + characters/<id>/memory/journal.jsonl
// Journal is an atomic commit log: one line = one complete commit (records/relations/shares/conflicts/revisions/idempotency).
// All persistent writes require an idempotency key (B1). Creation writes a MemoryRevision(create) (B2).

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';

const ERROR_CODES = new Set(['E_VALIDATION','E_UNAUTHORIZED','E_FORBIDDEN','E_SCOPE_DENIED','E_NOT_FOUND','E_CONFLICT','E_VERSION_MISMATCH','E_DUPLICATE','E_IMMUTABLE','E_RATE_LIMITED','E_LOCK_TIMEOUT','E_STORAGE','E_SCHEMA_UNSUPPORTED','E_DEPENDENCY','E_MODEL_UNAVAILABLE','E_CANCELED','E_INTERNAL']);
export function apiError(code, message = '', details = undefined) {
  const e = new Error(message || code);
  e.code = code;
  e.details = details;
  return e;
}

/** B4: derived idempotency key for event-driven Memory writes. */
export function eventIdempotencyKey({ characterId, consumerId, eventId, opSuffix }) {
  if (!characterId || !consumerId || !eventId || !opSuffix) throw apiError('E_VALIDATION', 'eventIdempotencyKey requires characterId, consumerId, eventId, opSuffix');
  return `evt:${characterId}:${consumerId}:${eventId}:${opSuffix}`;
}

// Admin/owner permissions are NEVER in defaults. An entry with memory.admin must be
// explicitly provisioned by the owner in an owner-only (0600) config file, and is not
// reachable from the Cordis tool adapter (which always uses dsh-main).
const DEFAULT_ENTRIES = {
  'dsh-main': { permissions: ['memory.read','memory.write','memory.share','memory.review'], allowedScopes: ['entry','shared','system'] },
};

const TYPES = new Set(['Identity','Semantic','Episodic','Relational','Emotional','Procedural','Preference','Goal','Diary','Reflection']);
const SOURCE_TYPES = new Set(['user_statement','observed_event','external_source','model_inference','user_import','system_generated','unknown']);
const SCOPES = new Set(['entry','shared','system','quarantine']);
const SENSITIVITIES = new Set(['normal','sensitive','restricted','unknown']);
const STATUSES = new Set(['active','archived','disputed','corrected','expired','pending']);

function nowMs() { return Date.now(); }
function sha256(text) { return createHash('sha256').update(text).digest('hex'); }
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function tokenize(q) {
  const s = String(q || '').toLowerCase();
  const out = new Set();
  for (const m of s.matchAll(/[a-z0-9_]{2,}/g)) out.add(m[0]);
  const cn = s.replace(/[^\u4e00-\u9fa5]+/g, ' ');
  for (const chunk of cn.split(/\s+/)) {
    if (!chunk) continue;
    for (let i = 0; i + 1 < chunk.length; i++) out.add(chunk.slice(i, i + 2));
  }
  return [...out];
}
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

export class MemoryService {
  constructor({ dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), characterId = 'xiyue', entries = DEFAULT_ENTRIES, lockTimeoutMs = 10000 } = {}) {
    this.dshHome = dshHome; this.lockTimeoutMs = lockTimeoutMs;
    this.root = path.join(dshHome, 'mind', 'v2');
    this.characterId = characterId;
    this.defaultEntries = clone(entries);
    this.lockFile = path.join(this.root, 'runtime', 'memory.lock');
    fs.mkdirSync(path.join(this.root, 'runtime'), { recursive: true });
    fs.mkdirSync(this.memDir(), { recursive: true });
  }
  memDir() { return path.join(this.root, 'characters', this.characterId, 'memory'); }
  cfgFile() { return path.join(this.root, 'config.json'); }
  journalFile() { return path.join(this.memDir(), 'journal.jsonl'); }

  setConfig(cfg) {
    fs.mkdirSync(path.dirname(this.cfgFile()), { recursive: true });
    const tmp = this.cfgFile() + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, this.cfgFile());
    fs.chmodSync(this.cfgFile(), 0o600);
  }
  _cfg() {
    try {
      const c = JSON.parse(fs.readFileSync(this.cfgFile(), 'utf8'));
      if (c && typeof c === 'object') return { characterId: c.characterId || this.characterId, entries: c.entries && typeof c.entries === 'object' ? c.entries : clone(this.defaultEntries) };
    } catch {}
    return { characterId: this.characterId, entries: clone(this.defaultEntries) };
  }
  _ctx(ctx) {
    const cfg = this._cfg();
    if (!ctx || typeof ctx !== 'object' || !ctx.entryId || (ctx.characterId || this.characterId) !== cfg.characterId) throw apiError('E_UNAUTHORIZED', 'invalid context');
    const entry = cfg.entries[ctx.entryId];
    if (!entry) throw apiError('E_UNAUTHORIZED', 'unregistered entry: ' + ctx.entryId);
    const permissions = new Set(Array.isArray(entry.permissions) ? entry.permissions : []);
    const allowedScopes = new Set(Array.isArray(entry.allowedScopes) ? entry.allowedScopes : []);
    if (permissions.has('memory.admin')) {
      // Trusted owner/admin identity requires an owner-only config file; names alone never grant admin.
      let st; try { st = fs.statSync(this.cfgFile()); } catch { st = null; }
      if (!st || (st.mode & 0o077) !== 0) throw apiError('E_FORBIDDEN', 'admin entry requires owner-only (0600) config file');
    }
    return { ctx, cfg, entryId: ctx.entryId, actorId: ctx.actorId, sessionId: ctx.sessionId, permissions, allowedScopes, admin: permissions.has('memory.admin') };
  }
  _perm(c, name, { adminOverride = true } = {}) {
    if (c.permissions.has(name)) return;
    if (adminOverride && c.admin) return;
    throw apiError('E_FORBIDDEN', 'missing permission: ' + name);
  }
  _canRead(rec, c, includeArchived = false) {
    if (!rec) return false;
    if (!includeArchived && rec.status === 'archived') return false;
    if (c.admin) return true;
    if (rec.sensitivity === 'restricted') return false;
    if (rec.privacyScope === 'quarantine') return false;
    if (rec.privacyScope === 'entry') {
      if (rec.sourceEntryId !== c.entryId) return false;
    } else if (!c.allowedScopes.has(rec.privacyScope)) return false;
    if (rec.privacyScope !== 'entry' && (rec.sensitivity === 'sensitive' || rec.sensitivity === 'unknown')) return false;
    return true;
  }
  _canWrite(rec, c) {
    if (c.admin) return true;
    return rec.privacyScope === 'entry' && rec.sourceEntryId === c.entryId && c.permissions.has('memory.write');
  }
  _procStart(pid) {
    try { const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); const i = s.lastIndexOf(')'); if (i < 0) return null; const rest = s.slice(i + 2).trim().split(/\s+/); return rest[19] || null; } catch { return null; }
  }
  _pidAlive(pid) {
    try { process.kill(pid, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); }
  }
  _lockInfo() { try { return JSON.parse(fs.readFileSync(this.lockFile, 'utf8')); } catch { return null; } }
  _withLock(fn) {
    fs.mkdirSync(path.dirname(this.lockFile), { recursive: true });
    const token = randomUUID(); const pid = process.pid; const host = os.hostname(); const procStart = this._procStart(pid);
    const hold = { pid, host, token, procStart, createdAt: nowMs() };
    const deadline = Date.now() + (this.lockTimeoutMs || 10000);
    let fd = null;
    while (true) {
      try {
        fd = fs.openSync(this.lockFile, 'wx', 0o600);
        fs.writeSync(fd, JSON.stringify(hold)); fs.fsyncSync(fd); fs.closeSync(fd); fd = null; break;
      } catch (e) {
        if (fd !== null) { try { fs.closeSync(fd); } catch {} fd = null; }
        if (e && e.code !== 'EEXIST') throw e;
        const info = this._lockInfo();
        let stale = false;
        if (info && info.host === host && Number.isInteger(info.pid)) {
          if (info.pid === pid) { stale = false; }
          else if (!this._pidAlive(info.pid)) stale = true;
          else if (info.procStart) { const cur = this._procStart(info.pid); if (cur && cur !== info.procStart) stale = true; }
        } else if (!info) {
          try { const st = fs.statSync(this.lockFile); if (Date.now() - st.mtimeMs > 60000) stale = true; } catch {}
        } else if (Date.now() - Number(info.createdAt || 0) > 300000) stale = true;
        if (stale) {
          // only remove the exact lock we judged stale (ownership check)
          const cur = this._lockInfo();
          if (!cur || (info && cur.token === info.token) || (!info && fs.existsSync(this.lockFile))) {
            try { fs.unlinkSync(this.lockFile); } catch {}
          }
          continue;
        }
        if (Date.now() >= deadline) throw apiError('E_LOCK_TIMEOUT', 'memory store lock timeout');
        sleepSync(10);
      }
    }
    try { return fn(); }
    finally {
      // release only if we still own it
      const cur = this._lockInfo();
      if (cur && cur.token === token) { try { fs.unlinkSync(this.lockFile); } catch {} }
    }
  }
  _readJournalRaw() { try { return fs.readFileSync(this.journalFile(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } }
  _checkpointFile() { return path.join(this.root, 'runtime', 'checkpoint.json'); }
  _readCheckpoint() { try { return JSON.parse(fs.readFileSync(this._checkpointFile(), 'utf8')); } catch { return null; } }
  _scanJournal(text) {
    const empty = { failure: null, lastSeq: 0, lastHash: 'genesis', frames: [], frameSeqs: [], validText: '' };
    if (!text) return empty;
    const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
    const frames = []; const frameSeqs = []; let expSeq = 1; let prev = 'genesis'; let lastSeq = 0; let lastHash = 'genesis';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fail = (msg) => ({ failure: { index: i, message: msg }, lastSeq, lastHash, frames, frameSeqs, validText: frames.length ? lines.slice(0, i).join('\n') + '\n' : '' });
      if (!line) return fail('empty line');
      let frame; try { frame = JSON.parse(line); } catch { return fail('invalid JSON'); }
      if (!frame || frame.format !== 'dsm-commit-v1') return fail('unknown frame format');
      if (frame.seq !== expSeq) return fail(`sequence mismatch (expected ${expSeq})`);
      if (frame.prev !== prev) return fail('prev hash mismatch');
      const h = sha256(canonical({ format: frame.format, seq: frame.seq, prev: frame.prev, commit: frame.commit }));
      if (frame.hash !== h) return fail('checksum mismatch');
      frames.push(frame.commit); frameSeqs.push(frame.seq); lastSeq = frame.seq; lastHash = frame.hash; prev = frame.hash; expSeq++;
    }
    return { failure: null, lastSeq, lastHash, frames, frameSeqs, validText: text };
  }
  _loadState() {
    const st = { records: new Map(), relations: new Map(), shares: new Map(), conflicts: new Map(), revisions: [], idem: new Map(), commits: [], commitSeqs: [], lastSeq: 0, lastHash: 'genesis', checkpointStale: false };
    const text = this._readJournalRaw();
    if (!text) return st;
    const scan = this._scanJournal(text);
    if (scan.failure) throw apiError('E_STORAGE', `journal corrupt at line ${scan.failure.index + 1}: ${scan.failure.message} (run recoverJournal for a torn tail; no silent skip)`, { line: scan.failure.index + 1, reason: scan.failure.message });
    for (const commit of scan.frames) {
      st.commits.push(commit);
      const ch = commit.changes || {};
      for (const r of ch.records || []) {
        const prev = st.records.get(r.id);
        if (!prev || (r.version ?? 0) >= (prev.version ?? 0)) st.records.set(r.id, r);
      }
      for (const r of ch.relations || []) st.relations.set(r.id, r);
      for (const s of ch.shares || []) st.shares.set(s.id, s);
      for (const c of ch.conflicts || []) st.conflicts.set(c.id, c);
      for (const r of ch.revisions || []) st.revisions.push(r);
      if (commit.idempotencyKey) {
        const k = this._idemKey(commit.scope, commit.op, commit.idempotencyKey);
        st.idem.set(k, { requestHash: commit.requestHash, result: commit.result, resultRecordIds: commit.resultRecordIds || [], scope: commit.scope, op: commit.op });
      }
    }
    st.lastSeq = scan.lastSeq; st.lastHash = scan.lastHash; st.commitSeqs = scan.frameSeqs || [];
    const cp = this._readCheckpoint();
    if (cp) {
      if (Number.isFinite(cp.lastSeq) && cp.lastSeq > st.lastSeq) throw apiError('E_STORAGE', 'journal is shorter than checkpoint; restore backup or recover manually');
      if (cp.lastSeq !== st.lastSeq || cp.lastHash !== st.lastHash) st.checkpointStale = true;
    } else st.checkpointStale = true;
    return st;
  }
  _writeJsonAtomic(file, obj) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID();
    const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(fd, JSON.stringify(obj, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
  }
  _writeCheckpoint(seq, hash) {
    const file = this._checkpointFile(); fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid;
    const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(fd, JSON.stringify({ lastSeq: seq, lastHash: hash, updatedAt: nowMs() })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
  }
  _appendCommit(st, commit) {
    const seq = (st.lastSeq || 0) + 1; const prev = st.lastHash || 'genesis';
    const hash = sha256(canonical({ format: 'dsm-commit-v1', seq, prev, commit }));
    const line = JSON.stringify({ format: 'dsm-commit-v1', seq, prev, commit, hash }) + '\n';
    const existed = fs.existsSync(this.journalFile());
    const fd = fs.openSync(this.journalFile(), 'a', 0o600);
    try { fs.writeSync(fd, line); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (!existed) { try { const dfd = fs.openSync(path.dirname(this.journalFile()), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {} }
    this._writeCheckpoint(seq, hash);
    st.lastSeq = seq; st.lastHash = hash; st.checkpointStale = false;
  }
  verifyJournal(ctx) {
    const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    return this._withLock(() => {
      const scan = this._scanJournal(this._readJournalRaw()); const cp = this._readCheckpoint();
      return { ok: !scan.failure, lastSeq: scan.lastSeq, lastHash: scan.lastHash, checkpoint: cp, checkpointStale: !cp || cp.lastSeq !== scan.lastSeq || cp.lastHash !== scan.lastHash, failure: scan.failure || null };
    });
  }
  recoverJournal(ctx) {
    const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    return this._withLock(() => {
      const text = this._readJournalRaw(); const scan = this._scanJournal(text);
      if (!scan.failure) { return { recovered: false, lastSeq: scan.lastSeq, lastHash: scan.lastHash }; }
      const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
      if (scan.failure.index !== lines.length - 1) throw apiError('E_STORAGE', `interior journal corruption at line ${scan.failure.index + 1}; not auto-truncating`, { line: scan.failure.index + 1 });
      const qdir = path.join(this.root, 'runtime', 'quarantine'); fs.mkdirSync(qdir, { recursive: true });
      const qfile = path.join(qdir, `journal-tail-${nowMs()}-${randomUUID()}.jsonl`);
      const qfd = fs.openSync(qfile, 'w', 0o600); try { fs.writeSync(qfd, lines.slice(scan.failure.index).join('\n') + '\n'); fs.fsyncSync(qfd); } finally { fs.closeSync(qfd); }
      const tmp = this.journalFile() + '.recover-' + process.pid;
      const wfd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(wfd, scan.validText); fs.fsyncSync(wfd); } finally { fs.closeSync(wfd); }
      fs.renameSync(tmp, this.journalFile());
      const cp = this._readCheckpoint();
      if (cp && Number(cp.lastSeq) > scan.lastSeq) this._writeCheckpoint(scan.lastSeq, scan.lastHash);
      return { recovered: true, quarantinedPath: qfile, droppedFromLine: scan.failure.index + 1, lastSeq: scan.lastSeq, lastHash: scan.lastHash, message: scan.failure.message };
    });
  }
  _idemKey(scope, op, key) {
    return JSON.stringify([scope.characterId, scope.entryId, scope.actorId ?? '', scope.sessionId ?? '', op, key]);
  }
  _makeCommit(c, op, input, requestHash, changes, result, resultRecordIds = []) {
    return {
      commitId: 'c_' + randomUUID(), at: nowMs(), op,
      scope: { characterId: c.cfg.characterId, entryId: c.entryId, actorId: c.actorId ?? null, sessionId: c.sessionId ?? null },
      idempotencyKey: input.idempotencyKey || null, requestHash: requestHash || null,
      changes, result, resultRecordIds,
    };
  }
  _checkIdem(c, st, op, key, requestHash, permName, { adminOverride = true, recordCheck = null } = {}) {
    if (typeof key !== 'string' || !key) throw apiError('E_VALIDATION', 'idempotencyKey required');
    // Permission checks must run before any cached result is returned.
    this._perm(c, permName, { adminOverride });
    const k = this._idemKey({ characterId: c.cfg.characterId, entryId: c.entryId, actorId: c.actorId ?? null, sessionId: c.sessionId ?? null }, op, key);
    const hit = st.idem.get(k);
    if (!hit) return null;
    if (hit.requestHash !== requestHash) throw apiError('E_CONFLICT', 'idempotency key reused with different payload');
    if ((hit.resultRecordIds || []).length && !c.admin && !c.permissions.has('memory.read')) throw apiError('E_FORBIDDEN', 'read permission revoked');
    for (const id of hit.resultRecordIds) {
      const rec = st.records.get(id); if (!rec) continue;
      // Normal archived records may be returned to an authorized caller on replay; restricted/revoked/deleted ones stay denied.
      const sensitive = rec.sensitivity === 'restricted' || rec.metadata?.revokedAt || rec.metadata?.deletedAt;
      if (!this._canRead(rec, c, sensitive ? false : true)) throw apiError('E_FORBIDDEN', 'result no longer readable');
    }
    if (recordCheck) recordCheck(st);
    return hit.result;
  }
  _requireKey(input) { if (typeof input?.idempotencyKey !== 'string' || !input.idempotencyKey) throw apiError('E_VALIDATION', 'idempotencyKey required'); }
  _makeRecord(c, input, extra = {}) {
    const now = nowMs();
    const types = Array.isArray(input.type) ? input.type.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()) : [];
    return {
      id: 'm_' + randomUUID(), characterId: c.cfg.characterId, sourceEntryId: input.privacyScope === 'entry' ? c.entryId : (input.sourceEntryId ?? null), sourceSessionId: input.sourceSessionId ?? null,
      type: types, classificationStatus: input.classificationStatus || (types.length ? 'classified' : 'unclassified'), tags: Array.isArray(input.tags) ? input.tags.filter(Boolean).slice(0, 32) : [],
      content: input.content, ...(input.summary ? { summary: input.summary } : {}), ...(Array.isArray(input.summaryOf) ? { summaryOf: input.summaryOf } : {}),
      sourceType: input.sourceType || 'unknown', confidence: input.confidence ?? null, importance: input.importance ?? null,
      privacyScope: input.privacyScope || 'entry', sensitivity: input.sensitivity || 'unknown',
      status: 'active', validFrom: input.validFrom ?? null, validUntil: input.validUntil ?? null,
      createdAt: input.createdAt ?? now, updatedAt: now, version: 1,
      ...(Array.isArray(input.sourceRecordIds) ? { sourceRecordIds: input.sourceRecordIds } : {}),
      ...(Array.isArray(input.rawArchiveRefs) ? { rawArchiveRefs: input.rawArchiveRefs } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
      ...extra,
    };
  }
  _revision(c, recordId, changeType, reason, prevV, newV, sourceEventId) {
    return { id: 'rev_' + randomUUID(), characterId: c.cfg.characterId, memoryId: recordId, previousVersion: prevV, newVersion: newV, changeType, reason: reason || '', sourceEventId: sourceEventId || null, actorContext: { entryId: c.entryId, actorId: c.actorId ?? null, sessionId: c.sessionId ?? null }, createdAt: nowMs() };
  }
  _validateContent(input) {
    if (typeof input?.content !== 'string' || !input.content.trim()) throw apiError('E_VALIDATION', 'content required');
    if (input.content.length > 16384) throw apiError('E_VALIDATION', 'content too long');
    if (input.sourceType && !SOURCE_TYPES.has(input.sourceType)) throw apiError('E_VALIDATION', 'invalid sourceType');
    if (input.sensitivity && !SENSITIVITIES.has(input.sensitivity)) throw apiError('E_VALIDATION', 'invalid sensitivity');
    if (input.privacyScope && !SCOPES.has(input.privacyScope)) throw apiError('E_VALIDATION', 'invalid privacyScope');
    if (input.type && (!Array.isArray(input.type) || input.type.some(t => typeof t !== 'string'))) throw apiError('E_VALIDATION', 'type must be string[]');
  }

  // ---- API ----
  remember(ctx, input) {
    this._requireKey(input); const c = this._ctx(ctx); this._perm(c, 'memory.write');
    this._validateContent(input);
    const scope = input.privacyScope || 'entry';
    if (!['entry','shared','system','quarantine'].includes(scope)) throw apiError('E_VALIDATION', 'invalid privacyScope');
    if (scope === 'entry' && !ctx.entryId) throw apiError('E_VALIDATION', 'entry scope requires entry');
    if (scope !== 'entry' && !c.admin) throw apiError('E_FORBIDDEN', 'scope requires admin');
    if (scope === 'quarantine' && !c.admin) throw apiError('E_FORBIDDEN', 'quarantine requires admin');
    const requestHash = sha256(canonical({ op: 'remember', input: { ...input, idempotencyKey: undefined } }));
    return this._withLock(() => {
      const st = this._loadState();
      const hit = this._checkIdem(c, st, 'remember', input.idempotencyKey, requestHash, 'memory.write'); if (hit) return hit;
      const rec = this._makeRecord(c, { ...input, privacyScope: scope, sourceEntryId: scope === 'entry' ? c.entryId : (scope === 'quarantine' ? null : (input.sourceEntryId ?? null)) });
      if (rec.sensitivity === 'restricted' && !c.admin) throw apiError('E_FORBIDDEN', 'restricted requires admin');
      const rev = this._revision(c, rec.id, 'create', input.reason || '', 0, 1, input.sourceEventId);
      const res = { record: rec, revisionId: rev.id };
      this._appendCommit(st, this._makeCommit(c, 'remember', input, requestHash, { records: [rec], revisions: [rev] }, res, [rec.id]));
      return res;
    });
  }
  read(ctx, { id, version, includeArchived = false } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); const rec = st.records.get(id);
    if (!rec) throw apiError('E_NOT_FOUND');
    if (!this._canRead(rec, c, includeArchived)) throw apiError('E_NOT_FOUND');
    if (version !== undefined) {
      if (!(version === rec.version)) this._perm(c, 'memory.review');
      const rows = st.revisions; // versions are stored in commits; reconstruct latest version at/before version from commit history
      // scan commits for records[0].id === id && version===version
      let found = null;
      for (const commit of st.commits) for (const r of (commit.changes?.records || [])) if (r.id === id && r.version === version) found = r;
      if (!found) throw apiError('E_NOT_FOUND');
      return { record: found, historyAvailable: true };
    }
    return { record: rec, historyAvailable: st.revisions.some(r => r.memoryId === id) };
  }
  find(ctx, query = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState();
    let items = [...st.records.values()].filter(r => this._canRead(r, c, !!query.includeArchived));
    if (query.ids) { const s = new Set(query.ids); items = items.filter(r => s.has(r.id)); }
    if (query.types?.length) items = items.filter(r => r.type.some(t => query.types.includes(t)));
    if (query.tags?.length) items = items.filter(r => query.tags.every(t => (r.tags || []).includes(t)));
    if (query.statuses?.length) items = items.filter(r => query.statuses.includes(r.status));
    if (query.sourceTypes?.length) items = items.filter(r => query.sourceTypes.includes(r.sourceType));
    if (query.timeFrom != null) items = items.filter(r => (r.createdAt ?? 0) >= query.timeFrom);
    if (query.timeTo != null) items = items.filter(r => (r.createdAt ?? 0) <= query.timeTo);
    if (query.privacyScopes?.length) { for (const s of query.privacyScopes) if (!c.allowedScopes.has(s) && !c.admin) throw apiError('E_SCOPE_DENIED'); items = items.filter(r => query.privacyScopes.includes(r.privacyScope)); }
    if (query.sourceEntryIds?.length) items = items.filter(r => query.sourceEntryIds.includes(r.sourceEntryId));
    if (query.text) { const toks = tokenize(query.text); items = items.filter(r => { const t = ((r.content || '') + ' ' + (r.tags || []).join(' ')).toLowerCase(); return toks.some(x => t.includes(x)); }); }
    const total = items.length; const sort = query.sort || 'updatedAt'; const offset = Math.max(0, query.offset || 0); const limit = Math.min(Math.max(query.limit || 50, 1), 200);
    items.sort((a, b) => sort === 'createdAt' ? (b.createdAt || 0) - (a.createdAt || 0) : (b.updatedAt || 0) - (a.updatedAt || 0));
    return { items: items.slice(offset, offset + limit).map(r => ({ id: r.id, snippet: (r.content || '').slice(0, 200), type: r.type, tags: r.tags, privacyScope: r.privacyScope, sourceEntryId: r.sourceEntryId, createdAt: r.createdAt, updatedAt: r.updatedAt, status: r.status })), total };
  }
  recall(ctx, { query, topN = 5, threshold = 0, filters = {} } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); const toks = tokenize(query);
    if (!toks.length) return { items: [] };
    const f = filters || {};
    if (f.privacyScopes?.length) for (const s of f.privacyScopes) if (!c.allowedScopes.has(s) && !c.admin) throw apiError('E_SCOPE_DENIED');
    const match = (r) => {
      if (f.types?.length && !r.type.some(t => f.types.includes(t))) return false;
      if (f.tags?.length && !f.tags.every(t => (r.tags || []).includes(t))) return false;
      if (f.statuses?.length && !f.statuses.includes(r.status)) return false;
      if (f.sourceTypes?.length && !f.sourceTypes.includes(r.sourceType)) return false;
      if (f.timeFrom != null && (r.createdAt ?? 0) < f.timeFrom) return false;
      if (f.timeTo != null && (r.createdAt ?? 0) > f.timeTo) return false;
      if (f.privacyScopes?.length && !f.privacyScopes.includes(r.privacyScope)) return false;
      if (f.sourceEntryIds?.length && !f.sourceEntryIds.includes(r.sourceEntryId)) return false;
      return true;
    };
    const now = nowMs(); const scores = new Map(); const byId = new Map();
    for (const r of st.records.values()) {
      if (!this._canRead(r, c, false) || !match(r)) continue;
      const text = ((r.content || '') + ' ' + (r.tags || []).join(' ') + ' ' + r.type.join(' ')).toLowerCase();
      let hits = 0; for (const t of toks) if (text.includes(t)) hits++;
      if (!hits) continue;
      const days = Math.max(0, (now - (r.updatedAt || r.createdAt || now)) / 86400000);
      const decay = 0.5 + 0.5 * Math.exp(-days / 30); // recency weighting, read-only
      const score = (hits / Math.min(toks.length, 4)) * decay;
      if (score <= threshold) continue;
      scores.set(r.id, score); byId.set(r.id, r);
    }
    // one-hop graph expansion (read-only; old graph recall capability)
    for (const [id, base] of [...scores.entries()]) {
      for (const rel of st.relations.values()) {
        if (rel.status !== 'active') continue;
        if (rel.fromId !== id && rel.toId !== id) continue;
        const otherId = rel.fromId === id ? rel.toId : rel.fromId;
        if (scores.has(otherId)) continue;
        const other = st.records.get(otherId); if (!other || !this._canRead(other, c, false) || !match(other)) continue;
        const edge = Number.isFinite(rel.weight) ? Math.max(0, Math.min(1, rel.weight)) : 0.5;
        const s = base * 0.35 * edge;
        if (s <= threshold) continue;
        scores.set(otherId, s); byId.set(otherId, other);
      }
    }
    const items = [...scores.entries()].map(([id, score]) => ({ record: byId.get(id), score })).filter(x => x.record);
    items.sort((a, b) => (b.score - a.score) || (b.record.updatedAt || 0) - (a.record.updatedAt || 0) || String(a.record.id).localeCompare(String(b.record.id)));
    return { items: items.slice(0, Math.min(Math.max(topN, 1), 20)) };
  }
  _change(ctx, id, expectedVersion, changeType, patchFn, reason, input, permName = 'memory.write', extraCheck = null) {
    this._requireKey(input); const c = this._ctx(ctx); this._perm(c, permName);
    const requestHash = sha256(canonical({ op: changeType, id, expectedVersion, patch: input.patch ?? input.type ?? input.sensitivity ?? null, reason: reason || input.reason || '' }));
    return this._withLock(() => {
      const st = this._loadState();
      const hit = this._checkIdem(c, st, changeType, input.idempotencyKey, requestHash, permName); if (hit) return hit;
      const cur = st.records.get(id); if (!cur) throw apiError('E_NOT_FOUND');
      if (!this._canRead(cur, c, true) || !this._canWrite(cur, c)) throw apiError('E_FORBIDDEN');
      if (expectedVersion !== undefined && cur.version !== expectedVersion) throw apiError('E_VERSION_MISMATCH', `expected ${expectedVersion}, got ${cur.version}`);
      if (extraCheck) extraCheck(c, cur);
      const next = { ...cur, ...patchFn(cur), version: cur.version + 1, updatedAt: nowMs() };
      const rev = this._revision(c, id, changeType, reason || input.reason || '', cur.version, next.version, input.sourceEventId);
      const res = { record: next, revisionId: rev.id };
      this._appendCommit(st, this._makeCommit(c, changeType, input, requestHash, { records: [next], revisions: [rev] }, res, [id]));
      return res;
    });
  }
  update(ctx, { id, expectedVersion, patch = {}, reason, sourceEventId, idempotencyKey }) {
    const input = { id, expectedVersion, patch, reason, sourceEventId, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'edit', (cur) => {
      const allowed = ['content','tags','sourceType','confidence','importance','validFrom','validUntil','metadata'];
      const p = {}; for (const k of allowed) if (patch[k] !== undefined) p[k] = patch[k];
      if (p.content !== undefined && (typeof p.content !== 'string' || !p.content.trim())) throw apiError('E_VALIDATION', 'content required');
      if (p.sourceType !== undefined && !SOURCE_TYPES.has(p.sourceType)) throw apiError('E_VALIDATION', 'invalid sourceType');
      return p;
    }, reason, input, 'memory.write');
  }
  classify(ctx, { id, expectedVersion, type, classificationStatus, reason, sourceEventId, idempotencyKey }) {
    if (!Array.isArray(type) || type.some(t => typeof t !== 'string')) throw apiError('E_VALIDATION', 'type must be string[]');
    const input = { id, expectedVersion, type, classificationStatus, reason, sourceEventId, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'classify', () => ({ type: [...type], classificationStatus: classificationStatus || (type.length ? 'classified' : 'unclassified') }), reason, input, 'memory.write');
  }
  archive(ctx, { id, expectedVersion, reason, idempotencyKey }) {
    const input = { id, expectedVersion, reason, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'archive', () => ({ status: 'archived' }), reason, input, 'memory.write');
  }
  restore(ctx, { id, expectedVersion, reason, idempotencyKey }) {
    const input = { id, expectedVersion, reason, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'restore', () => ({ status: 'active' }), reason, input, 'memory.write');
  }
  revise(ctx, { id, expectedVersion, patch = {}, reason, sourceEventId, idempotencyKey }) {
    const input = { id, expectedVersion, patch, reason, sourceEventId, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'correction', (cur) => {
      // Strict field whitelist: revision can never alter privacy/entry/sensitivity/type/status.
      const allowed = ['content','tags','sourceType','confidence','importance','validFrom','validUntil','metadata'];
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw apiError('E_VALIDATION', 'patch must be an object');
      const forbidden = Object.keys(patch).filter(k => !allowed.includes(k));
      if (forbidden.length) throw apiError('E_VALIDATION', 'fields not allowed in revise: ' + forbidden.join(','));
      const p = {}; for (const k of allowed) if (patch[k] !== undefined) p[k] = patch[k];
      if (p.content !== undefined && (typeof p.content !== 'string' || !p.content.trim())) throw apiError('E_VALIDATION', 'content required');
      if (p.sourceType !== undefined && !SOURCE_TYPES.has(p.sourceType)) throw apiError('E_VALIDATION', 'invalid sourceType');
      return { ...p, sourceRecordIds: [...new Set([...(cur.sourceRecordIds || []), id])] };
    }, reason, input, 'memory.write');
  }
  delete(ctx, { id, expectedVersion, reason, idempotencyKey }) {
    const input = { id, expectedVersion, reason, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'delete_soft', () => ({ status: 'archived', sensitivity: 'restricted', metadata: { ...(input.metadata || {}), deletedAt: nowMs() } }), reason, input, 'memory.admin');
  }
  revisionList(ctx, { memoryId, limit = 100, offset = 0 } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.review');
    const st = this._loadState(); const rec = st.records.get(memoryId); if (!rec) throw apiError('E_NOT_FOUND');
    if (!this._canRead(rec, c, true)) throw apiError('E_NOT_FOUND');
    const rows = st.revisions.filter(r => r.memoryId === memoryId).sort((a, b) => a.createdAt - b.createdAt);
    return { items: rows.slice(offset, offset + Math.min(limit, 500)), total: rows.length };
  }
  relate(ctx, { fromId, toId, relationType = 'related_to', directed = false, weight = null, sourceRecordId = null, confidence = null, reason = '', idempotencyKey }) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.write');
    const requestHash = sha256(canonical({ op: 'relate', fromId, toId, relationType, directed, weight, sourceRecordId, confidence }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'relate', idempotencyKey, requestHash, 'memory.write'); if (hit) return hit;
      const a = st.records.get(fromId), b = st.records.get(toId);
      if (!a || !b) throw apiError('E_NOT_FOUND');
      if (!this._canRead(a, c, true) || !this._canRead(b, c, true) || !this._canWrite(a, c)) throw apiError('E_FORBIDDEN');
      if ([...st.relations.values()].some(r => r.status === 'active' && r.fromId === fromId && r.toId === toId && r.relationType === relationType)) throw apiError('E_DUPLICATE');
      const rel = { id: 'r_' + randomUUID(), characterId: c.cfg.characterId, fromId, toId, relationType, directed, weight, sourceRecordId, confidence, createdAt: nowMs(), updatedAt: nowMs(), status: 'active', version: 1, legacy: null };
      const res = { relation: rel };
      this._appendCommit(st, this._makeCommit(c, 'relate', { idempotencyKey }, requestHash, { relations: [rel] }, res, [fromId, toId]));
      return res;
    });
  }
  unlink(ctx, { relationId, reason, idempotencyKey }) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.write');
    const requestHash = sha256(canonical({ op: 'unlink', relationId, reason }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'unlink', idempotencyKey, requestHash, 'memory.write'); if (hit) return hit;
      const rel = st.relations.get(relationId); if (!rel) throw apiError('E_NOT_FOUND');
      const a = st.records.get(rel.fromId); if (!a || !this._canRead(a, c, true) || !this._canWrite(a, c)) throw apiError('E_FORBIDDEN');
      const next = { ...rel, status: 'removed', updatedAt: nowMs(), version: rel.version + 1 };
      const res = { relation: next };
      this._appendCommit(st, this._makeCommit(c, 'unlink', { idempotencyKey }, requestHash, { relations: [next] }, res, [rel.fromId, rel.toId]));
      return res;
    });
  }
  graphQuery(ctx, { startIds = [], depth = 2, relationTypes = null } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); const seen = new Set(); const frontier = [...startIds]; const relations = new Map();
    for (let d = 0; d < Math.min(Math.max(depth, 0), 3); d++) {
      const next = [];
      for (const id of frontier) {
        if (seen.has(id)) continue; seen.add(id);
        for (const rel of st.relations.values()) {
          if (rel.status !== 'active') continue;
          if (relationTypes && !relationTypes.includes(rel.relationType)) continue;
          if (rel.fromId !== id && rel.toId !== id) continue;
          const other = rel.fromId === id ? rel.toId : rel.fromId;
          if (relations.has(rel.id)) continue;
          const a = st.records.get(rel.fromId), b = st.records.get(rel.toId);
          if (!a || !b || !this._canRead(a, c, false) || !this._canRead(b, c, false)) continue;
          relations.set(rel.id, rel); if (!seen.has(other)) next.push(other);
        }
      }
      frontier.splice(0, frontier.length, ...next);
    }
    const nodes = [...seen].map(id => st.records.get(id)).filter(r => r && this._canRead(r, c, false));
    return { nodes, relations: [...relations.values()] };
  }
  diaryWrite(ctx, input) {
    return this.remember(ctx, { ...input, type: ['Diary'], classificationStatus: 'classified', sourceType: input.sourceType || 'system_generated', privacyScope: input.privacyScope || 'entry', metadata: { ...(input.metadata || {}), ...(input.mood ? { mood: input.mood } : {}) } });
  }
  diaryRead(ctx, { limit = 20, from, to } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); let rows = [...st.records.values()].filter(r => this._canRead(r, c, false) && r.type.includes('Diary'));
    if (from != null) rows = rows.filter(r => (r.createdAt ?? 0) >= from); if (to != null) rows = rows.filter(r => (r.createdAt ?? 0) <= to);
    rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { items: rows.slice(0, Math.min(Math.max(limit, 1), 100)) };
  }
  timeline(ctx, { from, to, types, limit = 50, offset = 0 } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); let rows = [...st.records.values()].filter(r => this._canRead(r, c, false));
    if (types?.length) rows = rows.filter(r => r.type.some(t => types.includes(t)));
    if (from != null) rows = rows.filter(r => (r.createdAt ?? 0) >= from); if (to != null) rows = rows.filter(r => (r.createdAt ?? 0) <= to);
    rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    return { items: rows.slice(offset, offset + Math.min(limit, 200)).map(r => ({ id: r.id, createdAt: r.createdAt, type: r.type, snippet: (r.content || '').slice(0, 120) })), total: rows.length };
  }
  review(ctx, query = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const t = this.timeline(ctx, query);
    return { kind: 'review', generatedAt: nowMs(), items: t.items, note: 'read-only view; not persisted' };
  }
  deduplicate(ctx, { threshold = 0.78, limit = 100 } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); const rows = [...st.records.values()].filter(r => this._canRead(r, c, false) && r.status === 'active');
    const groups = []; const used = new Set();
    for (let i = 0; i < rows.length; i++) {
      if (used.has(rows[i].id)) continue; const A = new Set(tokenize(rows[i].content)); if (!A.size) continue; const dups = [];
      for (let j = i + 1; j < rows.length; j++) {
        if (used.has(rows[j].id)) continue; const B = new Set(tokenize(rows[j].content)); if (!B.size) continue;
        let inter = 0; for (const x of A) if (B.has(x)) inter++; const sim = inter / Math.min(A.size, B.size);
        if (sim >= threshold) dups.push({ id: rows[j].id, similarity: +sim.toFixed(3) });
      }
      if (dups.length) { used.add(rows[i].id); dups.forEach(d => used.add(d.id)); groups.push({ canonicalId: rows[i].id, duplicates: dups }); }
      if (groups.length >= limit) break;
    }
    return { groups };
  }
  consolidate(ctx, input = {}) {
    const apply = input.apply === true;
    if (!apply) return { dryRun: true, groups: this.deduplicate(ctx, input).groups };
    this._requireKey(input); const c = this._ctx(ctx); this._perm(c, 'memory.review');
    const groups = Array.isArray(input.groups) ? input.groups : [];
    if (!groups.length) throw apiError('E_VALIDATION', 'groups required when apply=true');
    // Strict validation: no self-merge, no duplicate records across groups, no empty duplicate sets.
    const seen = new Set();
    for (const group of groups) {
      if (!group || typeof group.canonicalId !== 'string' || !group.canonicalId) throw apiError('E_VALIDATION', 'invalid canonicalId');
      if (seen.has(group.canonicalId)) throw apiError('E_VALIDATION', 'record appears more than once in groups: ' + group.canonicalId);
      seen.add(group.canonicalId);
      if (!Array.isArray(group.duplicates) || !group.duplicates.length) throw apiError('E_VALIDATION', 'duplicates required for group');
      for (const dup of group.duplicates) {
        if (!dup || typeof dup.id !== 'string' || !dup.id) throw apiError('E_VALIDATION', 'invalid duplicate id');
        if (dup.id === group.canonicalId) throw apiError('E_VALIDATION', 'self-merge is not allowed: ' + dup.id);
        if (seen.has(dup.id)) throw apiError('E_VALIDATION', 'record appears more than once in groups: ' + dup.id);
        seen.add(dup.id);
      }
    }
    const expectedVersions = input.expectedVersions || {};
    const requestHash = sha256(canonical({ op: 'consolidate', groups, expectedVersions }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'consolidate', input.idempotencyKey, requestHash, 'memory.review'); if (hit) return hit;
      const changes = { records: [], relations: [], revisions: [] }; const applied = []; const resultIds = new Set();
      for (const group of groups) {
        const canonical = st.records.get(group.canonicalId); if (!canonical) throw apiError('E_NOT_FOUND');
        if (canonical.status !== 'active') throw apiError('E_CONFLICT', 'canonical record is not active');
        if (!this._canRead(canonical, c, true) || !this._canWrite(canonical, c)) throw apiError('E_FORBIDDEN');
        for (const dup of group.duplicates || []) {
          const rec = st.records.get(dup.id); if (!rec) throw apiError('E_NOT_FOUND');
          if (rec.status !== 'active') throw apiError('E_CONFLICT', 'duplicate record is not active');
          if (!this._canRead(rec, c, true) || !this._canWrite(rec, c)) throw apiError('E_FORBIDDEN');
          const ev = expectedVersions[rec.id]; if (ev === undefined) throw apiError('E_VALIDATION', 'expectedVersion required for each modified record: ' + rec.id);
          if (rec.version !== ev) throw apiError('E_VERSION_MISMATCH', `record ${rec.id}: expected ${ev}, got ${rec.version}`);
          const cev = expectedVersions[canonical.id]; if (cev !== undefined && canonical.version !== cev) throw apiError('E_VERSION_MISMATCH', `canonical ${canonical.id}`);
          const next = { ...rec, status: 'archived', supersededBy: canonical.id, version: rec.version + 1, updatedAt: nowMs(), sourceRecordIds: [...new Set([...(rec.sourceRecordIds || []), canonical.id])] };
          changes.records.push(next);
          changes.revisions.push(this._revision(c, rec.id, 'merge', 'merged into ' + canonical.id, rec.version, next.version, null));
          changes.relations.push({ id: 'r_' + randomUUID(), characterId: c.cfg.characterId, fromId: rec.id, toId: canonical.id, relationType: 'merged_into', directed: true, weight: null, sourceRecordId: null, confidence: null, createdAt: nowMs(), updatedAt: nowMs(), status: 'active', version: 1 });
          applied.push({ archivedId: rec.id, canonicalId: canonical.id }); resultIds.add(rec.id); resultIds.add(canonical.id);
        }
      }
      const res = { dryRun: false, applied };
      this._appendCommit(st, this._makeCommit(c, 'consolidate', input, requestHash, changes, res, [...resultIds]));
      return res;
    });
  }
  // ---- sharing / access ----
  sharePropose(ctx, { sourceMemoryId, reason = '', sensitivity, idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.share');
    const requestHash = sha256(canonical({ op: 'share.propose', sourceMemoryId, reason }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'share.propose', idempotencyKey, requestHash, 'memory.share'); if (hit) return hit;
      const src = st.records.get(sourceMemoryId); if (!src) throw apiError('E_NOT_FOUND');
      if (src.privacyScope !== 'entry' || src.sourceEntryId !== c.entryId) throw apiError('E_FORBIDDEN');
      if (src.sensitivity === 'restricted') throw apiError('E_FORBIDDEN');
      if ((src.sensitivity === 'sensitive' || src.sensitivity === 'unknown') && !c.admin) throw apiError('E_FORBIDDEN', 'sensitive/unknown requires admin');
      const share = { id: 'sh_' + randomUUID(), characterId: c.cfg.characterId, sourceEntryId: c.entryId, sourceMemoryId, targetScope: 'shared', status: 'candidate', sensitivity: sensitivity || src.sensitivity || 'unknown', decisionReason: '', createdAt: nowMs(), version: 1 };
      const res = { share };
      this._appendCommit(st, this._makeCommit(c, 'share.propose', { idempotencyKey }, requestHash, { shares: [share] }, res, []));
      return res;
    });
  }
  shareApprove(ctx, { shareId, reason = '', idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.share.approve', { adminOverride: false });
    const requestHash = sha256(canonical({ op: 'share.approve', shareId, reason }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'share.approve', idempotencyKey, requestHash, 'memory.share.approve', { adminOverride: false }); if (hit) return hit;
      const sh = st.shares.get(shareId); if (!sh) throw apiError('E_NOT_FOUND');
      if (sh.status !== 'candidate') throw apiError('E_CONFLICT', 'invalid share status');
      const src = st.records.get(sh.sourceMemoryId); if (!src) throw apiError('E_NOT_FOUND');
      const shared = this._makeRecord(c, { content: src.content, type: src.type, tags: src.tags, sourceType: src.sourceType, confidence: src.confidence, importance: src.importance, privacyScope: 'shared', sensitivity: 'normal', sourceRecordIds: [src.id], summary: src.summary, summaryOf: src.summaryOf, metadata: src.metadata }, { sourceEntryId: sh.sourceEntryId });
      const rev = this._revision(c, shared.id, 'create', 'share approved', 0, 1, null);
      const rel = { id: 'r_' + randomUUID(), characterId: c.cfg.characterId, fromId: shared.id, toId: src.id, relationType: 'shared_from', directed: true, weight: null, sourceRecordId: null, confidence: null, createdAt: nowMs(), updatedAt: nowMs(), status: 'active', version: 1 };
      const nextShare = { ...sh, status: 'approved', decisionReason: reason, approvedBy: c.entryId, decidedAt: nowMs(), sharedRecordId: shared.id, version: sh.version + 1 };
      const res = { share: nextShare, sharedRecord: shared, revisionId: rev.id };
      this._appendCommit(st, this._makeCommit(c, 'share.approve', { idempotencyKey }, requestHash, { shares: [nextShare], records: [shared], revisions: [rev], relations: [rel] }, res, [shared.id, src.id]));
      return res;
    });
  }
  shareReject(ctx, { shareId, reason = '', idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.share.approve', { adminOverride: false });
    const requestHash = sha256(canonical({ op: 'share.reject', shareId, reason }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'share.reject', idempotencyKey, requestHash, 'memory.share.approve', { adminOverride: false }); if (hit) return hit;
      const sh = st.shares.get(shareId); if (!sh) throw apiError('E_NOT_FOUND');
      if (sh.status !== 'candidate') throw apiError('E_CONFLICT', 'invalid share status');
      const next = { ...sh, status: 'rejected', decisionReason: reason, decidedAt: nowMs(), version: sh.version + 1 };
      this._appendCommit(st, this._makeCommit(c, 'share.reject', { idempotencyKey }, requestHash, { shares: [next] }, { share: next }, []));
      return { share: next };
    });
  }
  shareRevoke(ctx, { shareId, reason = '', idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.share');
    const requestHash = sha256(canonical({ op: 'share.revoke', shareId, reason }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'share.revoke', idempotencyKey, requestHash, 'memory.share'); if (hit) return hit;
      const sh = st.shares.get(shareId); if (!sh) throw apiError('E_NOT_FOUND');
      if (!c.admin && sh.sourceEntryId !== c.entryId) throw apiError('E_FORBIDDEN');
      if (sh.status !== 'approved') throw apiError('E_CONFLICT', 'invalid share status');
      const next = { ...sh, status: 'revoked', decisionReason: reason, revokedAt: nowMs(), version: sh.version + 1 };
      const changes = { shares: [next], records: [], revisions: [] };
      const shared = sh.sharedRecordId ? st.records.get(sh.sharedRecordId) : null;
      if (shared) {
        const archived = { ...shared, status: 'archived', sensitivity: 'restricted', version: shared.version + 1, updatedAt: nowMs(), metadata: { ...(shared.metadata || {}), revokedAt: nowMs() } };
        changes.records.push(archived);
        changes.revisions.push(this._revision(c, shared.id, 'revoke', reason, shared.version, archived.version, null));
      }
      const res = { share: next };
      this._appendCommit(st, this._makeCommit(c, 'share.revoke', { idempotencyKey }, requestHash, changes, res, shared ? [shared.id] : []));
      return res;
    });
  }
  updateSensitivity(ctx, { id, expectedVersion, sensitivity, reason, idempotencyKey }) {
    if (!SENSITIVITIES.has(sensitivity)) throw apiError('E_VALIDATION', 'invalid sensitivity');
    const input = { id, expectedVersion, sensitivity, reason, idempotencyKey };
    return this._change(ctx, id, expectedVersion, 'edit', () => ({ sensitivity }), reason, input, 'memory.admin');
  }
  migrationReview(ctx, { items = [], reason = '', idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    if (!Array.isArray(items) || !items.length) throw apiError('E_VALIDATION', 'items required');
    const requestHash = sha256(canonical({ op: 'migration.review', items, reason }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'migration.review', idempotencyKey, requestHash, 'memory.admin'); if (hit) return hit;
      const changes = { records: [], revisions: [] }; const results = []; const ids = [];
      for (const it of items) {
        const rec = st.records.get(it.recordId); if (!rec) throw apiError('E_NOT_FOUND');
        if (rec.privacyScope !== 'quarantine') throw apiError('E_CONFLICT', 'record is not in quarantine');
        if (it.expectedVersion === undefined) throw apiError('E_VALIDATION', 'expectedVersion required per record');
        if (rec.version !== it.expectedVersion) throw apiError('E_VERSION_MISMATCH', `record ${rec.id}: expected ${it.expectedVersion}, got ${rec.version}`);
        const target = it.targetScope;
        if (!['entry','shared','system'].includes(target)) throw apiError('E_VALIDATION', 'invalid targetScope');
        const sourceEntryId = target === 'entry' ? (it.sourceEntryId || null) : (rec.sourceEntryId ?? null);
        if (target === 'entry' && !sourceEntryId) throw apiError('E_VALIDATION', 'entry target requires sourceEntryId');
        const okEntry = target !== 'entry' || Boolean(c.cfg.entries[sourceEntryId]);
        if (!okEntry) throw apiError('E_VALIDATION', 'unknown sourceEntryId');
        const next = { ...rec, privacyScope: target, sourceEntryId, version: rec.version + 1, updatedAt: nowMs() };
        const rev = this._revision(c, rec.id, 'quarantine_review', reason, rec.version, next.version, null);
        changes.records.push(next); changes.revisions.push(rev); results.push({ record: next, revisionId: rev.id }); ids.push(rec.id);
      }
      const res = { items: results };
      this._appendCommit(st, this._makeCommit(c, 'migration.review', { idempotencyKey }, requestHash, changes, res, ids));
      return res;
    });
  }
  // ---- conflicts ----
  conflictDetect(ctx, { pairs = null, idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.review');
    let pairList = pairs;
    if (!pairList) {
      const groups = this.deduplicate(ctx, { threshold: 0.78 }).groups;
      pairList = []; for (const g of groups) for (const d of g.duplicates) pairList.push({ aId: g.canonicalId, bId: d.id });
    }
    const requestHash = sha256(canonical({ op: 'conflict.detect', pairList }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'conflict.detect', idempotencyKey, requestHash, 'memory.review'); if (hit) return hit;
      const open = new Set([...st.conflicts.values()].filter(x => x.status === 'open').map(x => x.pairKey));
      const created = []; const now = nowMs();
      for (const p of pairList) {
        if (!p || !p.aId || !p.bId || p.aId === p.bId) throw apiError('E_VALIDATION', 'invalid conflict pair');
        const a = st.records.get(p.aId), b = st.records.get(p.bId); if (!a || !b) throw apiError('E_NOT_FOUND');
        if (!this._canRead(a, c, true) || !this._canRead(b, c, true)) throw apiError('E_FORBIDDEN');
        const key = [p.aId, p.bId].sort().join('|');
        if (open.has(key)) continue; open.add(key);
        const conf = { id: 'cf_' + randomUUID(), characterId: c.cfg.characterId, kind: p.kind || 'near_duplicate', pairKey: key, recordIds: [p.aId, p.bId], evidence: p.evidence || null, status: 'open', resolution: null, chosenRecordIds: [], createdAt: now, updatedAt: now, version: 1 };
        created.push(conf);
      }
      const res = { conflicts: created };
      this._appendCommit(st, this._makeCommit(c, 'conflict.detect', { idempotencyKey }, requestHash, { conflicts: created }, res, []));
      return res;
    });
  }
  conflictList(ctx, { status, limit = 50 } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); const rows = [...st.conflicts.values()].filter(x => (!status || x.status === status) && x.recordIds.every(id => { const r = st.records.get(id); return !r || this._canRead(r, c, true); }));
    return { items: rows.slice(0, Math.min(limit, 200)), total: rows.length };
  }
  conflictResolve(ctx, { conflictId, action, chosenRecordIds = [], expectedVersions = {}, reason = '', idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.review');
    const actions = ['prefer_a','prefer_b','keep_both','mark_unknown'];
    if (!actions.includes(action)) throw apiError('E_VALIDATION', 'invalid conflict action');
    const requestHash = sha256(canonical({ op: 'conflict.resolve', conflictId, action, chosenRecordIds, expectedVersions, reason }));
    const checkRecords = (st) => {
      const cf = st.conflicts.get(conflictId); if (!cf) return;
      const a = st.records.get(cf.recordIds[0]), b = st.records.get(cf.recordIds[1]);
      if (!a || !b) throw apiError('E_NOT_FOUND');
      if (!this._canRead(a, c, true) || !this._canRead(b, c, true)) throw apiError('E_FORBIDDEN', 'conflict record no longer readable');
      if (action === 'prefer_a' || action === 'prefer_b') {
        const lose = action === 'prefer_a' ? b : a;
        if (!this._canWrite(lose, c)) throw apiError('E_FORBIDDEN', 'no write permission on losing record');
      } else if (action === 'mark_unknown') {
        if (!this._canWrite(a, c) || !this._canWrite(b, c)) throw apiError('E_FORBIDDEN', 'no write permission for mark_unknown');
      }
    };
    return this._withLock(() => {
      const st = this._loadState();
      const hit = this._checkIdem(c, st, 'conflict.resolve', idempotencyKey, requestHash, 'memory.review', { recordCheck: checkRecords }); if (hit) return hit;
      const cf = st.conflicts.get(conflictId); if (!cf) throw apiError('E_NOT_FOUND');
      if (cf.status !== 'open') throw apiError('E_CONFLICT', 'conflict already resolved');
      const a = st.records.get(cf.recordIds[0]), b = st.records.get(cf.recordIds[1]); if (!a || !b) throw apiError('E_NOT_FOUND');
      checkRecords(st); // fresh permission check for the non-cached path too (R2)
      const changes = { records: [], revisions: [], conflicts: [] }; const now = nowMs();
      let chosen = [];
      if (action === 'prefer_a' || action === 'prefer_b') {
        const win = action === 'prefer_a' ? a : b; const lose = action === 'prefer_a' ? b : a;
        const ev = expectedVersions[lose.id]; if (ev === undefined) throw apiError('E_VALIDATION', 'expectedVersion required for modified record: ' + lose.id);
        if (ev !== lose.version) throw apiError('E_VERSION_MISMATCH', `record ${lose.id}: expected ${ev}, got ${lose.version}`);
        if (!this._canWrite(lose, c)) throw apiError('E_FORBIDDEN');
        const next = { ...lose, status: 'archived', supersededBy: win.id, version: lose.version + 1, updatedAt: now };
        changes.records.push(next); changes.revisions.push(this._revision(c, lose.id, 'conflict_resolve', reason, lose.version, next.version, null)); chosen = [win.id];
      } else if (action === 'keep_both') {
        chosen = [a.id, b.id];
      } else { // mark_unknown: both records enter disputed/unknown, content preserved, new versions + revisions
        for (const rec of [a, b]) {
          const ev = expectedVersions[rec.id]; if (ev === undefined) throw apiError('E_VALIDATION', 'expectedVersion required for modified record: ' + rec.id);
          if (ev !== rec.version) throw apiError('E_VERSION_MISMATCH', `record ${rec.id}: expected ${ev}, got ${rec.version}`);
          if (!this._canWrite(rec, c)) throw apiError('E_FORBIDDEN');
          const next = { ...rec, status: 'disputed', version: rec.version + 1, updatedAt: now, metadata: { ...(rec.metadata || {}), conflictUncertainty: { conflictId: cf.id, resolution: 'unknown', since: now } } };
          changes.records.push(next);
          changes.revisions.push(this._revision(c, rec.id, 'conflict_resolve', 'mark_unknown: ' + reason, rec.version, next.version, null));
        }
        chosen = [];
      }
      const nextCf = { ...cf, status: 'resolved', resolution: action, chosenRecordIds: action === 'mark_unknown' ? [] : (chosen.length ? chosen : chosenRecordIds), decisionReason: reason, resolvedAt: now, updatedAt: now, version: cf.version + 1 };
      changes.conflicts.push(nextCf);
      const res = { conflict: nextCf, changes };
      this._appendCommit(st, this._makeCommit(c, 'conflict.resolve', { idempotencyKey }, requestHash, changes, res, [a.id, b.id]));
      return res;
    });
  }

  // ---- export / import / backup / verify / rollback ----
  _manifestDigests(manifestPath) {
    const manifestBytes = fs.readFileSync(manifestPath);
    let manifest; try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { throw apiError('E_VALIDATION', 'manifest is not valid JSON'); }
    if (!manifest || typeof manifest !== 'object') throw apiError('E_VALIDATION', 'manifest is not an object');
    const files = {};
    for (const [name, meta] of Object.entries(manifest.files || {})) {
      const p = path.join(path.dirname(manifestPath), name); if (!fs.existsSync(p)) throw apiError('E_STORAGE', 'manifest file missing: ' + name);
      const buf = fs.readFileSync(p);
      files[name] = { sha256: sha256(buf), bytes: buf.length };
    }
    return { manifest, manifestSha: sha256(manifestBytes), files };
  }
  _validateImport(c, manifestPath, st) {
    const md = this._manifestDigests(manifestPath); const manifest = md.manifest;
    if (manifest.format !== 'dsm-manifest-v1') throw apiError('E_VALIDATION', 'manifest.format must be dsm-manifest-v1');
    if (manifest.kind !== 'export') throw apiError('E_VALIDATION', 'manifest.kind must be export');
    if (manifest.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'manifest characterId does not match target character');
    if (!manifest.files || !manifest.files['bundle.json']) throw apiError('E_VALIDATION', 'manifest lacks bundle.json');
    for (const [name, meta] of Object.entries(manifest.files)) {
      if (!meta || typeof meta.sha256 !== 'string' || typeof meta.bytes !== 'number') throw apiError('E_VALIDATION', 'bad manifest file entry: ' + name);
      const got = md.files[name];
      if (!got) throw apiError('E_STORAGE', 'manifest file missing: ' + name);
      if (got.bytes !== meta.bytes) throw apiError('E_STORAGE', `manifest byte size mismatch: ${name}`);
      if (got.sha256 !== meta.sha256) throw apiError('E_STORAGE', `manifest sha256 mismatch: ${name}`);
    }
    const bundlePath = path.join(path.dirname(manifestPath), 'bundle.json');
    const bundleBytes = fs.readFileSync(bundlePath); let bundle; try { bundle = JSON.parse(bundleBytes.toString('utf8')); } catch { throw apiError('E_VALIDATION', 'bundle is not valid JSON'); }
    if (!bundle || bundle.format !== 'dsm-export-v1') throw apiError('E_VALIDATION', 'bad bundle format');
    if (bundle.schemaVersion !== 1) throw apiError('E_SCHEMA_UNSUPPORTED', 'unsupported bundle schemaVersion');
    if (bundle.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'bundle characterId does not match target character');
    if (!Array.isArray(bundle.commits)) throw apiError('E_VALIDATION', 'bundle.commits must be an array');
    const ws = bundle.watermark && typeof bundle.watermark === 'object' ? bundle.watermark : null;
    if (!ws || !Number.isInteger(ws.lastSeq) || typeof ws.lastHash !== 'string') throw apiError('E_VALIDATION', 'bad bundle watermark');
    if (!Number.isInteger(bundle.sinceSeq) || bundle.sinceSeq < 0) throw apiError('E_VALIDATION', 'bad bundle sinceSeq');
    const expect = sha256(canonical({ format: bundle.format, schemaVersion: bundle.schemaVersion, characterId: bundle.characterId, generatedAt: bundle.generatedAt, sinceSeq: bundle.sinceSeq, watermark: bundle.watermark, commits: bundle.commits }));
    if (bundle.sha256 !== expect) throw apiError('E_STORAGE', 'bundle checksum mismatch');
    const seenCommit = new Set(); const seenVersions = new Map(); const existingCommitIds = new Set(st.commits.map(x => x.commitId));
    const versionMap = new Map(); // id -> Map(version->canonical)
    for (const cm of st.commits) for (const r of (cm.changes?.records || [])) { if (!versionMap.has(r.id)) versionMap.set(r.id, new Map()); versionMap.get(r.id).set(r.version, canonical(r)); }
    const maxVersion = new Map(); for (const [id, m] of versionMap) maxVersion.set(id, Math.max(...m.keys()));
    const toAppend = []; let skipped = 0;
    for (let ci = 0; ci < bundle.commits.length; ci++) {
      const cm = bundle.commits[ci];
      if (!cm || typeof cm !== 'object' || typeof cm.commitId !== 'string' || !cm.commitId || typeof cm.op !== 'string') throw apiError('E_VALIDATION', `bad commit at ${ci}`);
      if (!cm.changes || typeof cm.changes !== 'object' || Array.isArray(cm.changes)) throw apiError('E_VALIDATION', `bad commit changes at ${ci}`);
      if (!cm.scope || typeof cm.scope !== 'object' || cm.scope.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', `commit scope character mismatch at ${ci}`);
      for (const k of ['records','relations','shares','conflicts','revisions']) if (cm.changes[k] !== undefined && !Array.isArray(cm.changes[k])) throw apiError('E_VALIDATION', `changes.${k} must be an array at ${ci}`);
      for (const r of (cm.changes.records || [])) {
        if (!r || typeof r.id !== 'string' || !r.id || !Number.isInteger(r.version) || r.version < 1) throw apiError('E_VALIDATION', `bad record at commit ${ci}`);
        if (r.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'record characterId mismatch: ' + r.id);
        if (typeof r.content !== 'string' || !Array.isArray(r.type) || typeof r.status !== 'string' || !SCOPES.has(r.privacyScope) || !SENSITIVITIES.has(r.sensitivity)) throw apiError('E_VALIDATION', 'bad record fields: ' + r.id);
        if (!Array.isArray(r.tags)) throw apiError('E_VALIDATION', 'bad record tags: ' + r.id);
      }
      for (const r of (cm.changes.relations || [])) {
        if (!r || typeof r.id !== 'string' || !r.id || typeof r.fromId !== 'string' || typeof r.toId !== 'string' || !Number.isInteger(r.version) || r.version < 1 || typeof r.relationType !== 'string') throw apiError('E_VALIDATION', `bad relation at commit ${ci}`);
        if (r.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'relation characterId mismatch: ' + r.id);
      }
      for (const r of (cm.changes.revisions || [])) {
        if (!r || typeof r.id !== 'string' || !r.id || typeof r.memoryId !== 'string' || !Number.isInteger(r.previousVersion) || !Number.isInteger(r.newVersion) || r.newVersion <= r.previousVersion || typeof r.changeType !== 'string') throw apiError('E_VALIDATION', `bad revision at commit ${ci}`);
        if (r.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'revision characterId mismatch: ' + r.id);
      }
      for (const r of (cm.changes.shares || [])) {
        if (!r || typeof r.id !== 'string' || !r.id || typeof r.status !== 'string' || typeof r.characterId !== 'string') throw apiError('E_VALIDATION', `bad share at commit ${ci}`);
        if (r.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'share characterId mismatch: ' + r.id);
      }
      for (const r of (cm.changes.conflicts || [])) {
        if (!r || typeof r.id !== 'string' || !r.id || !Array.isArray(r.recordIds) || typeof r.characterId !== 'string') throw apiError('E_VALIDATION', `bad conflict at commit ${ci}`);
        if (r.characterId !== c.cfg.characterId) throw apiError('E_FORBIDDEN', 'conflict characterId mismatch: ' + r.id);
      }
      if (existingCommitIds.has(cm.commitId)) { skipped++; continue; }
      if (seenCommit.has(cm.commitId)) throw apiError('E_VALIDATION', 'duplicate commitId inside bundle: ' + cm.commitId);
      seenCommit.add(cm.commitId);
      for (const r of (cm.changes.records || [])) {
        const canon = canonical(r);
        if (!seenVersions.has(r.id)) seenVersions.set(r.id, new Map());
        const vm = seenVersions.get(r.id);
        if (vm.has(r.version)) { if (vm.get(r.version) !== canon) throw apiError('E_CONFLICT', `bundle contains conflicting record version ${r.id}@${r.version}`); }
        vm.set(r.version, canon);
        const existingVm = versionMap.get(r.id);
        if (existingVm && existingVm.has(r.version) && existingVm.get(r.version) !== canon) throw apiError('E_CONFLICT', `record version conflict with existing data: ${r.id}@${r.version}`);
        const max = maxVersion.get(r.id) ?? 0; if (max > r.version) throw apiError('E_CONFLICT', `stale record version in bundle: ${r.id}@${r.version} (existing max ${max})`);
        maxVersion.set(r.id, Math.max(max, r.version));
      }
      toAppend.push(cm);
    }
    // R8 item 3: cross-object referential integrity
    const allRecordIds = new Set(st.records.keys());
    for (const cm of bundle.commits) for (const r of (cm.changes?.records || [])) allRecordIds.add(r.id);
    for (let ci = 0; ci < bundle.commits.length; ci++) {
      const ch = bundle.commits[ci].changes || {};
      for (const r of (ch.relations || [])) {
        if (!allRecordIds.has(r.fromId) || !allRecordIds.has(r.toId)) throw apiError('E_VALIDATION', `relation references missing record at commit ${ci}`);
        if (r.sourceRecordId != null && !allRecordIds.has(r.sourceRecordId)) throw apiError('E_VALIDATION', `relation sourceRecordId missing at commit ${ci}`);
      }
      for (const r of (ch.revisions || [])) if (!allRecordIds.has(r.memoryId)) throw apiError('E_VALIDATION', `revision references missing memoryId at commit ${ci}`);
      for (const r of (ch.shares || [])) {
        if (r.sourceMemoryId != null && !allRecordIds.has(r.sourceMemoryId)) throw apiError('E_VALIDATION', `share sourceMemoryId missing at commit ${ci}`);
        if (r.sharedRecordId != null && !allRecordIds.has(r.sharedRecordId)) throw apiError('E_VALIDATION', `share sharedRecordId missing at commit ${ci}`);
      }
      for (const r of (ch.conflicts || [])) for (const id of (r.recordIds || [])) if (!allRecordIds.has(id)) throw apiError('E_VALIDATION', `conflict references missing record at commit ${ci}`);
    }
    return { manifest, manifestSha: md.manifestSha, bundle, bundleSha: sha256(bundleBytes), toAppend, skipped };
  }
  export(ctx, { outDir, sinceSeq = 0, idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    if (!Number.isInteger(sinceSeq) || sinceSeq < 0) throw apiError('E_VALIDATION', 'sinceSeq must be a non-negative integer');
    const requestHash = sha256(canonical({ op: 'export', outDir: outDir || null, sinceSeq }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'export', idempotencyKey, requestHash, 'memory.admin'); if (hit) return hit;
      const dir = outDir || path.join(this.root, 'exports', `export-${nowMs()}`);
      fs.mkdirSync(dir, { recursive: true });
      const watermark = { lastSeq: st.lastSeq, lastHash: st.lastHash };
      const commits = st.commits.filter((x, i) => (st.commitSeqs?.[i] ?? i + 1) > sinceSeq);
      const header = { format: 'dsm-export-v1', schemaVersion: 1, characterId: c.cfg.characterId, generatedAt: nowMs(), sinceSeq, watermark, commits };
      header.sha256 = sha256(canonical({ format: header.format, schemaVersion: header.schemaVersion, characterId: header.characterId, generatedAt: header.generatedAt, sinceSeq: header.sinceSeq, watermark: header.watermark, commits }));
      const bundlePath = path.join(dir, 'bundle.json'); this._writeJsonAtomic(bundlePath, header);
      const manifest = { format: 'dsm-manifest-v1', kind: 'export', characterId: c.cfg.characterId, createdAt: header.generatedAt, sinceSeq, watermark, counts: { commits: commits.length }, files: { 'bundle.json': { sha256: sha256(fs.readFileSync(bundlePath)), bytes: fs.statSync(bundlePath).size } } };
      const manifestPath = path.join(dir, 'manifest.json'); this._writeJsonAtomic(manifestPath, manifest);
      const res = { status: 'exported', path: bundlePath, manifestPath, manifest };
      this._appendCommit(st, this._makeCommit(c, 'export', { idempotencyKey }, requestHash, {}, res, []));
      return res;
    });
  }
  import(ctx, { manifestPath, dryRun = true, idempotencyKey } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    if (!manifestPath) throw apiError('E_VALIDATION', 'manifestPath required');
    if (dryRun) {
      const st = this._loadState(); const v = this._validateImport(c, manifestPath, st);
      return { dryRun: true, valid: true, commits: v.bundle.commits.length, toImport: v.toAppend.length, skipped: v.skipped, watermark: v.bundle.watermark };
    }
    this._requireKey({ idempotencyKey });
    return this._withLock(() => {
      const st = this._loadState();
      // Bind idempotency to the actual manifest + bundle bytes before structural validation.
      let msha = null, bsha = null;
      try { msha = sha256(fs.readFileSync(manifestPath)); } catch {}
      try { msha = sha256(fs.readFileSync(manifestPath)); const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); const bp = path.join(path.dirname(manifestPath), 'bundle.json'); bsha = sha256(fs.readFileSync(bp)); } catch {}
      const requestHash = sha256(canonical({ op: 'import', manifestSha: msha, bundleSha: bsha }));
      const hit = this._checkIdem(c, st, 'import', idempotencyKey, requestHash, 'memory.admin'); if (hit) return hit;
      const v = this._validateImport(c, manifestPath, st);
      if (v.manifestSha !== msha || v.bundleSha !== bsha) throw apiError('E_CONFLICT', 'manifest/bundle changed during import');
      for (const cm of v.toAppend) this._appendCommit(st, cm);
      const res = { dryRun: false, imported: v.toAppend.length, skipped: v.skipped };
      this._appendCommit(st, this._makeCommit(c, 'import', { idempotencyKey }, requestHash, {}, res, []));
      return res;
    });
  }
  backup(ctx, { outDir, idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    const requestHash = sha256(canonical({ op: 'backup', outDir: outDir || null }));
    return this._withLock(() => {
      const st = this._loadState(); const hit = this._checkIdem(c, st, 'backup', idempotencyKey, requestHash, 'memory.admin'); if (hit) return hit;
      const dir = outDir || path.join(this.root, 'backups', `backup-${nowMs()}`);
      fs.mkdirSync(dir, { recursive: true });
      const files = {}; let bytes = 0;
      for (const [name, src] of [['journal.jsonl', this.journalFile()], ['config.json', this.cfgFile()], ['checkpoint.json', this._checkpointFile()]]) {
        if (!fs.existsSync(src)) continue;
        const dst = path.join(dir, name); fs.copyFileSync(src, dst); fs.chmodSync(dst, 0o600);
        const buf = fs.readFileSync(dst); files[name] = { sha256: sha256(buf), bytes: buf.length }; bytes += buf.length;
      }
      const manifest = { format: 'dsm-manifest-v1', kind: 'backup', characterId: c.cfg.characterId, createdAt: nowMs(), watermark: { lastSeq: st.lastSeq, lastHash: st.lastHash }, files };
      const manifestPath = path.join(dir, 'manifest.json'); this._writeJsonAtomic(manifestPath, manifest);
      const res = { status: 'backed_up', path: dir, manifestPath, manifest };
      this._appendCommit(st, this._makeCommit(c, 'backup', { idempotencyKey }, requestHash, {}, res, []));
      return res;
    });
  }
  verify(ctx, { manifestPath } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    if (!manifestPath) throw apiError('E_VALIDATION', 'manifestPath required');
    const dir = path.dirname(manifestPath); const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const results = {}; let ok = true;
    for (const [name, meta] of Object.entries(manifest.files || {})) {
      const p = path.join(dir, name);
      if (!fs.existsSync(p)) { results[name] = { ok: false, reason: 'missing' }; ok = false; continue; }
      const h = sha256(fs.readFileSync(p)); const good = h === meta.sha256; results[name] = { ok: good, sha256: h }; if (!good) ok = false;
    }
    return { ok, kind: manifest.kind, files: results };
  }
  _snapshotManifest(manifestPath, { kind, characterId } = {}) {
    const manifestBytes = fs.readFileSync(manifestPath);
    let manifest; try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { throw apiError('E_VALIDATION', 'manifest is not valid JSON'); }
    if (!manifest || typeof manifest !== 'object') throw apiError('E_VALIDATION', 'manifest is not an object');
    if (manifest.format !== 'dsm-manifest-v1') throw apiError('E_VALIDATION', 'manifest.format must be dsm-manifest-v1');
    if (kind && manifest.kind !== kind) throw apiError('E_VALIDATION', 'manifest.kind must be ' + kind);
    if (characterId && manifest.characterId !== characterId) throw apiError('E_FORBIDDEN', 'backup manifest characterId does not match current character');
    const dir = path.dirname(manifestPath); const buffers = {}; const digests = {};
    for (const [name, meta] of Object.entries(manifest.files || {})) {
      if (!meta || typeof meta.sha256 !== 'string' || typeof meta.bytes !== 'number') throw apiError('E_VALIDATION', 'bad manifest file entry: ' + name);
      const p = path.join(dir, name); if (!fs.existsSync(p)) throw apiError('E_STORAGE', 'manifest file missing: ' + name);
      const buf = fs.readFileSync(p);
      if (buf.length !== meta.bytes) throw apiError('E_STORAGE', 'manifest byte size mismatch: ' + name);
      if (sha256(buf) !== meta.sha256) throw apiError('E_STORAGE', 'manifest sha256 mismatch: ' + name);
      buffers[name] = buf; digests[name] = { sha256: meta.sha256, bytes: meta.bytes };
    }
    return { manifest, manifestSha: sha256(manifestBytes), buffers, digests };
  }
  _writeBufferAtomic(file, buf) {
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID();
    const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
  }
  rollback(ctx, { manifestPath, idempotencyKey } = {}) {
    this._requireKey({ idempotencyKey }); const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    return this._withLock(() => {
      // R8 item 4/5: character check + snapshot inside lock; restore uses the exact verified bytes.
      const snap = this._snapshotManifest(manifestPath, { kind: 'backup', characterId: c.cfg.characterId });
      const requestHash = sha256(canonical({ op: 'rollback', manifestSha: snap.manifestSha, files: snap.digests }));
      const st = this._loadState();
      const hit = this._checkIdem(c, st, 'rollback', idempotencyKey, requestHash, 'memory.admin'); if (hit) return hit;
      if (!snap.buffers['journal.jsonl']) throw apiError('E_STORAGE', 'backup lacks journal.jsonl');
      const sinceSeq = Number.isInteger(snap.manifest.watermark?.lastSeq) ? snap.manifest.watermark.lastSeq : 0;
      const outDir = path.join(this.root, 'runtime', 'rollback-exports', `rollback-${nowMs()}`); fs.mkdirSync(outDir, { recursive: true });
      const commits = st.commits.filter((x, i) => (st.commitSeqs?.[i] ?? i + 1) > sinceSeq);
      const header = { format: 'dsm-export-v1', schemaVersion: 1, characterId: c.cfg.characterId, generatedAt: nowMs(), sinceSeq, watermark: { lastSeq: st.lastSeq, lastHash: st.lastHash }, commits };
      header.sha256 = sha256(canonical({ format: header.format, schemaVersion: header.schemaVersion, characterId: header.characterId, generatedAt: header.generatedAt, sinceSeq: header.sinceSeq, watermark: header.watermark, commits }));
      const bundlePath = path.join(outDir, 'bundle.json'); this._writeJsonAtomic(bundlePath, header);
      const report = { rollbackAt: nowMs(), backupManifest: manifestPath, deltaExport: bundlePath, deltaCommits: commits.length, deltaSinceSeq: sinceSeq, previousWatermark: { lastSeq: st.lastSeq, lastHash: st.lastHash }, restoredWatermark: snap.manifest.watermark || null };
      this._writeJsonAtomic(path.join(outDir, 'rollback-report.json'), report);
      // restore from the verified snapshots (never re-read the backup path here)
      this._writeBufferAtomic(this.journalFile(), snap.buffers['journal.jsonl']);
      if (snap.buffers['checkpoint.json']) this._writeBufferAtomic(this._checkpointFile(), snap.buffers['checkpoint.json']);
      const res = { status: 'rolled_back', ...report, idempotencyKey };
      const st2 = this._loadState();
      this._appendCommit(st2, this._makeCommit(c, 'rollback', { idempotencyKey }, requestHash, {}, res, []));
      return res;
    });
  }

  // ---- legacy migration (DSH Mind v1 -> quarantine) ----
  _planLegacy(st, c, { sea, sourceFile, diaryFile, graph, diary }) {
    const now = nowMs(); const changes = { records: [], revisions: [], relations: [], conflicts: [] };
    const nodes = Array.isArray(graph.nodes) ? graph.nodes : []; const edges = Array.isArray(graph.edges) ? graph.edges : [];
    const stats = { nodes: { total: nodes.length, importable: 0, invalid: 0, duplicate: 0, contentConflict: 0, conflict: 0, skippedExisting: 0 }, edges: { total: edges.length, importable: 0, invalid: 0, dangling: 0, duplicate: 0, skippedExisting: 0 }, diary: { total: diary.length, importable: 0, invalid: 0, duplicate: 0, conflict: 0, skippedExisting: 0 } };
    const conflictIds = []; const validNodeIds = new Set(); const seenNodeIds = new Set(); const nodeById = new Map(); let dupCounter = 0;
    for (const n of nodes) {
      if (!n || typeof n.id !== 'string' || !n.id || typeof n.text !== 'string') { stats.nodes.invalid++; continue; }
      validNodeIds.add(n.id);
      const first = nodeById.get(n.id);
      if (first) {
        if (first.text === n.text) { stats.nodes.duplicate++; continue; }
        // Same ID, different content: keep both records and open a conflict for review.
        stats.nodes.contentConflict++;
        let uid = `legacy:${sea}:dup:${++dupCounter}:${n.id}`;
        while (st.records.has(uid) || seenNodeIds.has(uid) || nodeById.has(uid)) uid = `legacy:${sea}:dup:${++dupCounter}:${n.id}`;
        seenNodeIds.add(uid);
        const rec = { id: uid, characterId: c.cfg.characterId, sourceEntryId: null, sourceSessionId: null, type: [], classificationStatus: 'unclassified', tags: Array.isArray(n.tags) ? n.tags.filter(Boolean) : [], content: n.text, sourceType: 'unknown', confidence: null, importance: null, privacyScope: 'quarantine', sensitivity: 'unknown', status: 'active', validFrom: null, validUntil: null, createdAt: n.created ? n.created * 1000 : null, updatedAt: now, version: 1, rawArchiveRefs: [], metadata: {}, legacy: { sea, level: n.level, weight: n.weight, hits: n.hits, raw: n.raw, source: n.source, createdAtSec: n.created, updatedAtSec: n.updated, duplicateOf: n.id, originalNodeId: n.id, migrationFlags: ['legacy-import','quarantine','duplicate-id-content-conflict'], proposedSource: sea } };
        changes.records.push(rec); changes.revisions.push(this._revision(c, rec.id, 'create', 'legacy duplicate-ID content conflict (quarantine)', 0, 1, null));
        changes.conflicts.push({ id: 'cf_' + randomUUID(), characterId: c.cfg.characterId, kind: 'legacy_duplicate_id', pairKey: [n.id, uid].sort().join('|'), recordIds: [n.id, uid], evidence: { sourceFile, nodeId: n.id, contentConflict: true }, status: 'open', resolution: null, chosenRecordIds: [], createdAt: now, updatedAt: now, version: 1 });
        stats.nodes.importable++;
        continue;
      }
      nodeById.set(n.id, n); seenNodeIds.add(n.id);
      const existing = st.records.get(n.id);
      if (existing) {
        if (existing.legacy && existing.legacy.sea === sea && existing.content === n.text) { stats.nodes.skippedExisting++; }
        else { stats.nodes.conflict++; conflictIds.push(n.id); }
        continue;
      }
      stats.nodes.importable++;
      const rec = { id: n.id, characterId: c.cfg.characterId, sourceEntryId: null, sourceSessionId: null, type: [], classificationStatus: 'unclassified', tags: Array.isArray(n.tags) ? n.tags.filter(Boolean) : [], content: n.text, sourceType: 'unknown', confidence: null, importance: null, privacyScope: 'quarantine', sensitivity: 'unknown', status: 'active', validFrom: null, validUntil: null, createdAt: n.created ? n.created * 1000 : null, updatedAt: now, version: 1, rawArchiveRefs: [], metadata: {}, legacy: { sea, level: n.level, weight: n.weight, hits: n.hits, raw: n.raw, source: n.source, createdAtSec: n.created, updatedAtSec: n.updated, migrationFlags: ['legacy-import','quarantine'], proposedSource: sea } };
      changes.records.push(rec); changes.revisions.push(this._revision(c, rec.id, 'create', 'legacy import (quarantine)', 0, 1, null));
    }
    const seenEdgeKeys = new Set();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!Array.isArray(e) || e.length < 2 || typeof e[0] !== 'string' || typeof e[1] !== 'string') { stats.edges.invalid++; continue; }
      const [fromId, toId, w, tag] = e;
      if (!(validNodeIds.has(fromId) || st.records.has(fromId)) || !(validNodeIds.has(toId) || st.records.has(toId))) { stats.edges.dangling++; continue; }
      const rid = 'legacy:' + sea + ':edge:' + i;
      if (st.relations.has(rid)) { stats.edges.skippedExisting++; continue; }
      const edgeKey = `${fromId}|${toId}|${tag ?? ''}`;
      if (seenEdgeKeys.has(edgeKey)) { stats.edges.duplicate++; continue; }
      seenEdgeKeys.add(edgeKey);
      stats.edges.importable++;
      changes.relations.push({ id: rid, characterId: c.cfg.characterId, fromId, toId, relationType: 'related_to', directed: false, weight: typeof w === 'number' ? w : null, sourceRecordId: null, confidence: null, createdAt: null, updatedAt: now, status: 'active', version: 1, legacy: { tag, originalWeight: w, sea } });
    }
    for (const d of diary) {
      const content = d && d.data ? d.data['内容'] : undefined;
      if (typeof content !== 'string' || !content.trim()) { stats.diary.invalid++; continue; }
      const rid = `diary:${sea}:${d.line}`;
      const existing = st.records.get(rid);
      if (existing) {
        if (existing.legacy && existing.legacy.sea === sea && existing.content === content) stats.diary.skippedExisting++;
        else { stats.diary.conflict++; conflictIds.push(rid); }
        continue;
      }
      stats.diary.importable++;
      let createdAt = null; const tt = d.data['时间']; if (typeof tt === 'string') { const ms = Date.parse(tt.replace(' ', 'T') + ':00+08:00'); if (!Number.isNaN(ms)) createdAt = ms; }
      const rec = { id: rid, characterId: c.cfg.characterId, sourceEntryId: null, sourceSessionId: null, type: ['Diary'], classificationStatus: 'classified', tags: [], content, sourceType: 'unknown', confidence: null, importance: null, privacyScope: 'quarantine', sensitivity: 'unknown', status: 'active', validFrom: null, validUntil: null, createdAt, updatedAt: now, version: 1, rawArchiveRefs: [], metadata: { mood: d.data['心情'] ?? null }, legacy: { sea, sourceFile: diaryFile, lineNo: d.line, timeText: tt ?? null, mood: d.data['心情'] ?? null, migrationFlags: ['legacy-import','quarantine'] } };
      changes.records.push(rec); changes.revisions.push(this._revision(c, rec.id, 'create', 'legacy diary import (quarantine)', 0, 1, null));
    }
    const summary = {
      nodes: stats.nodes.total, edges: stats.edges.total, diary: stats.diary.total,
      importableNodes: stats.nodes.importable, importableEdges: stats.edges.importable, importableDiary: stats.diary.importable,
      conflicts: stats.nodes.conflict + stats.diary.conflict, conflictIds,
      invalid: stats.nodes.invalid + stats.edges.invalid + stats.diary.invalid,
      dangling: stats.edges.dangling, duplicates: stats.nodes.duplicate + stats.edges.duplicate + stats.diary.duplicate, contentConflicts: stats.nodes.contentConflict,
      skippedExisting: stats.nodes.skippedExisting + stats.edges.skippedExisting + stats.diary.skippedExisting,
      stats,
    };
    return { changes, summary };
  }
  migrateLegacy(ctx, { sea = 'xiyue', rootFile = null, dryRun = true, idempotencyKey } = {}) {
    const c = this._ctx(ctx); this._perm(c, 'memory.admin');
    const sourceFile = rootFile ? path.resolve(this.dshHome, rootFile) : path.join(this.dshHome, 'mind', 'seas', sea, 'mind_graph.json');
    const diaryFile = rootFile ? null : path.join(this.dshHome, 'mind', 'seas', sea, 'diary', 'riji.jsonl');
    if (!fs.existsSync(sourceFile)) return { dryRun, missing: true, sourceFile, sea, nodes: 0, edges: 0, diary: 0, importableNodes: 0, importableEdges: 0, importableDiary: 0, conflicts: 0, conflictIds: [], invalid: 0, dangling: 0, duplicates: 0, skippedExisting: 0 };
    const graphBytes = fs.readFileSync(sourceFile); let graph; try { graph = JSON.parse(graphBytes.toString('utf8')); } catch { throw apiError('E_VALIDATION', 'legacy graph is not valid JSON'); }
    const diaryBytes = diaryFile && fs.existsSync(diaryFile) ? fs.readFileSync(diaryFile) : null;
    const diary = diaryBytes ? diaryBytes.toString('utf8').split('\n').filter(Boolean).map((l, i) => { try { return { line: i + 1, data: JSON.parse(l) }; } catch { return { line: i + 1, data: null }; } }) : [];
    const graphSha = sha256(graphBytes); const diarySha = diaryBytes ? sha256(diaryBytes) : null;
    const requestHash = sha256(canonical({ op: 'migrate.legacy', sea, sourceFile, graphSha, diarySha }));
    if (dryRun) {
      const st = this._loadState(); const plan = this._planLegacy(st, c, { sea, sourceFile, diaryFile, graph, diary });
      return { dryRun: true, ok: plan.summary.conflicts === 0, sourceFile, sea, graphSha, diarySha, ...plan.summary };
    }
    this._requireKey({ idempotencyKey });
    return this._withLock(() => {
      const st = this._loadState();
      const hit = this._checkIdem(c, st, 'migrate.legacy', idempotencyKey, requestHash, 'memory.admin'); if (hit) return hit;
      const plan = this._planLegacy(st, c, { sea, sourceFile, diaryFile, graph, diary });
      if (plan.summary.conflicts > 0) throw apiError('E_CONFLICT', 'legacy migration ID conflicts', { conflictIds: plan.summary.conflictIds, stats: plan.summary.stats });
      const res = { dryRun: false, sourceFile, sea, graphSha, diarySha, ...plan.summary, importedNodes: plan.summary.importableNodes, importedEdges: plan.summary.importableEdges, importedDiary: plan.summary.importableDiary };
      this._appendCommit(st, this._makeCommit(c, 'migrate.legacy', { idempotencyKey }, requestHash, plan.changes, res, []));
      return res;
    });
  }

  accessCheck(ctx, { operation, scope } = {}) {
    const c = this._ctx(ctx);
    const need = { read:'memory.read', write:'memory.write', share:'memory.share', review:'memory.review', admin:'memory.admin' }[operation] || operation;
    const allowed = c.permissions.has(need) || (c.admin && need !== 'memory.share.approve');
    return { allowed, effectiveScopes: [...c.allowedScopes].filter(s => scope ? s === scope : true) };
  }
  stats(ctx) {
    const c = this._ctx(ctx); this._perm(c, 'memory.read');
    const st = this._loadState(); const all = [...st.records.values()].filter(r => this._canRead(r, c, true));
    const out = { total: all.length, byScope: {}, byStatus: {}, byType: {}, bySensitivity: {} };
    for (const r of all) { out.byScope[r.privacyScope] = (out.byScope[r.privacyScope] || 0) + 1; out.byStatus[r.status] = (out.byStatus[r.status] || 0) + 1; out.bySensitivity[r.sensitivity] = (out.bySensitivity[r.sensitivity] || 0) + 1; for (const t of r.type) out.byType[t] = (out.byType[t] || 0) + 1; }
    return out;
  }
}

export { DEFAULT_ENTRIES };
