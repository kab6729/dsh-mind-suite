// Read-only compatibility reader for the legacy L3 raw chat archive:
//   $DSH_HOME/mind/seas/<sea>/chat/<sessionId>/<YYYY-MM-DD>.jsonl
// Row format: {"时间":"...","侧":"u|a","序号":N,"内容":"..."}
// This module NEVER writes, rewrites, or migrates the raw archive.
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_LIMIT = 8;
function safeSid(sid) {
  const s = String(sid ?? '').trim();
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(s) || s === '.' || s === '..') return null;
  return s;
}
function safeSea(sea) {
  const s = String(sea ?? '').trim();
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(s) || s === '.' || s === '..') return null;
  return s;
}
function isWithin(baseReal, targetReal) {
  const rel = path.relative(baseReal, targetReal);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
function checkedSeaPaths(dshHome, sea) {
  const s = safeSea(sea); if (!s) return null;
  const home = path.resolve(String(dshHome ?? ''));
  let homeReal; try { homeReal = fs.realpathSync(home); } catch { return null; }
  const seaDir = path.join(home, 'mind', 'seas', s);
  const chatDir = path.join(seaDir, 'chat');
  let seaReal, chatReal;
  try { seaReal = fs.realpathSync(seaDir); chatReal = fs.realpathSync(chatDir); } catch { return null; }
  // Boundary is anchored on the trusted DSH_HOME (not on realpath(chatDir)), so
  // replacing seas/<sea> or chat with an outside symlink is rejected.
  if (!isWithin(homeReal, seaReal) || !isWithin(homeReal, chatReal)) return null;
  return { homeReal, seaDir, chatDir };
}
export function chatRoot(dshHome, sea) {
  const s = safeSea(sea);
  return s ? path.join(dshHome, 'mind', 'seas', s, 'chat') : null;
}
export function chatSessionDir(dshHome, sea, sid) {
  const s = safeSea(sea), id = safeSid(sid);
  if (!s || !id) return null;
  const paths = checkedSeaPaths(dshHome, s); if (!paths) return null;
  const expected = path.join(paths.chatDir, id);
  let realSession; try { realSession = fs.realpathSync(expected); } catch { return null; }
  if (!isWithin(paths.homeReal, realSession) || !isWithin(paths.chatDir, realSession)) return null;
  return expected;
}
function listDays(dshHome, sea, sid) { const dir = chatSessionDir(dshHome, sea, sid); if (!dir) return []; try { return fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort(); } catch { return []; } }
function tokenize(q) {
  const s = String(q || '').toLowerCase(); const out = new Set();
  for (const m of s.matchAll(/[a-z0-9_]{2,}/g)) out.add(m[0]);
  const cn = s.replace(/[^\u4e00-\u9fa5]+/g, ' ');
  for (const chunk of cn.split(/\s+/)) { if (!chunk) continue; for (let i = 0; i + 1 < chunk.length; i++) out.add(chunk.slice(i, i + 2)); }
  return [...out];
}
export function queryWords(query) {
  const raw = String(query || '').trim(); if (!raw) return [];
  if (/\s/.test(raw)) return [...new Set(raw.split(/\s+/).map(w => w.trim().toLowerCase()).filter(Boolean))].slice(0, 8);
  return tokenize(raw); // tokenize() lowercases ASCII words too
}
export function listChats(dshHome, sea) {
  let dirs = []; const paths = checkedSeaPaths(dshHome, sea); if (!paths) return [];
  try { dirs = fs.readdirSync(paths.chatDir, { withFileTypes: true }).filter(d => d.isDirectory() && safeSid(d.name)).map(d => d.name); } catch { return []; }
  return dirs.map(sid => { const days = listDays(dshHome, sea, sid); return { sessionId: sid, days: days.length, first: days[0]?.replace('.jsonl', '') || null, last: days[days.length - 1]?.replace('.jsonl', '') || null }; });
}
export function findChat(dshHome, sea, { query = '', from = '', to = '', sessionId = '', limit = DEFAULT_LIMIT, offset = 0 } = {}) {
  const words = queryWords(query); const lim = Math.max(1, Math.min(Number(limit) || DEFAULT_LIMIT, 20)); const skip = Math.max(0, Number(offset) || 0);
  const fromDay = String(from || '').slice(0, 10); const toDay = String(to || '').slice(0, 10);
  const sids = sessionId ? [safeSid(sessionId)].filter(Boolean) : listChats(dshHome, sea).map(c => c.sessionId);
  const hits = [];
  for (const sid of sids) {
    let days = listDays(dshHome, sea, sid);
    if (fromDay) days = days.filter(d => d.slice(0, 10) >= fromDay);
    if (toDay) days = days.filter(d => d.slice(0, 10) <= toDay);
    for (const day of days) {
      let lines; try { lines = fs.readFileSync(path.join(chatSessionDir(dshHome, sea, sid), day), 'utf8').split('\n'); } catch { continue; }
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]; if (!line.trim()) continue; let row; try { row = JSON.parse(line); } catch { continue; }
        const text = String(row.内容 || ''); const hay = text.toLowerCase(); const found = words.length ? words.filter(w => hay.includes(w)) : [];
        if (words.length && !found.length) continue;
        hits.push({ ref: `${day.replace('.jsonl', '')}:${i + 1}:${sid}`, time: row.时间 || day.slice(0, 10), side: row.侧 === 'a' ? '我' : '对方', text, hits: found.length, missing: words.filter(w => !found.includes(w)) });
      }
    }
  }
  hits.sort((a, b) => (b.hits - a.hits) || String(b.time).localeCompare(String(a.time)));
  const page = hits.slice(skip, skip + lim);
  return { items: page, total: hits.length, remaining: Math.max(0, hits.length - skip - page.length), words };
}
export function readChat(dshHome, sea, ref, span = 2) {
  const m = /^(\d{4}-\d{2}-\d{2}):(\d+):([A-Za-z0-9._-]+)$/.exec(String(ref || '').trim());
  if (!m) return { ok: false, error: 'ref 长这样：2026-12-02:37:会话id，从 findChat 的结果里抄' };
  const [, day, lineNo, sid] = m; const dir = chatSessionDir(dshHome, sea, sid); if (!dir) return { ok: false, error: '这个 ref 对应的会话不合法' };
  const file = path.join(dir, day + '.jsonl'); let lines; try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return { ok: false, error: '这个 ref 对应的文件不在了' }; }
  const at = Number(lineNo) - 1; if (at < 0 || at >= lines.length) return { ok: false, error: '这个 ref 的行号超出范围' };
  const s = Math.max(0, at - span), e = Math.min(lines.length, at + span + 1); const rows = [];
  for (let i = s; i < e; i++) { if (!lines[i] || !lines[i].trim()) continue; try { const row = JSON.parse(lines[i]); rows.push({ line: i + 1, time: row.时间, side: row.侧 === 'a' ? '我' : '对方', text: row.内容, here: i === at }); } catch {} }
  return { ok: true, ref, rows };
}
export function chatStats(dshHome, sea) {
  const list = listChats(dshHome, sea); let lines = 0;
  for (const c of list) for (const day of listDays(dshHome, sea, c.sessionId)) { try { lines += fs.readFileSync(path.join(chatSessionDir(dshHome, sea, c.sessionId), day), 'utf8').split('\n').filter(l => l.trim()).length; } catch {} }
  return { sessions: list.length, rows: lines, list };
}
