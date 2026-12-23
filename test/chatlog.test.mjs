import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findChat, readChat, chatStats, chatRoot, chatSessionDir, supportsNoFollow } from '../lib/chatlog.js';
import { MemoryService } from '../lib/service.js';
import { buildTools } from '../lib/index.js';

function fixture() {
  const dshHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-'));
  const dir = path.join(dshHome, 'mind', 'seas', 'xiyue', 'chat', 's1');
  fs.mkdirSync(dir, { recursive: true });
  const rows = [
    { 时间: '2026-12-20 10:00:00', 侧: 'u', 序号: 1, 内容: 'hello apple' },
    { 时间: '2026-12-20 10:00:01', 侧: 'a', 序号: 2, 内容: 'banana' },
    { 时间: '2026-12-20 10:00:02', 侧: 'u', 序号: 3, 内容: 'apple pie is good' },
  ];
  const file = path.join(dir, '2026-12-20.jsonl');
  fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, '2026-12-21.jsonl'), JSON.stringify({ 时间: '2026-12-21 09:00:00', 侧: 'a', 序号: 4, 内容: 'green apple' }) + '\n');
  return { dshHome, dir, file };
}

test('legacy chatlog: findChat/readChat keep old ref semantics and are read-only', () => {
  const { dshHome, file } = fixture();
  const before = fs.readFileSync(file);
  const f = findChat(dshHome, 'xiyue', { query: 'apple' });
  assert.equal(f.total, 3);
  assert.ok(f.items.some(x => x.ref === '2026-12-20:1:s1' && x.side === '对方'));
  assert.ok(f.items.some(x => x.ref === '2026-12-20:3:s1' && x.side === '对方'));
  const both = findChat(dshHome, 'xiyue', { query: 'apple pie' });
  assert.equal(both.items[0].ref, '2026-12-20:3:s1'); assert.deepEqual(both.items[0].missing, []);
  const day = findChat(dshHome, 'xiyue', { query: '', from: '2026-12-21', to: '2026-12-21' });
  assert.equal(day.total, 1); assert.equal(day.items[0].content, undefined);
  assert.equal(day.items[0].text, 'green apple');
  const r = readChat(dshHome, 'xiyue', '2026-12-20:1:s1', 1);
  assert.equal(r.ok, true); assert.equal(r.rows.length, 2); assert.equal(r.rows[0].here, true); assert.equal(r.rows[1].line, 2);
  assert.equal(readChat(dshHome, 'xiyue', 'bad-ref', 2).ok, false);
  assert.equal(chatStats(dshHome, 'xiyue').rows, 4);
  assert.ok(fs.readFileSync(file).equals(before)); // read-only: raw archive unchanged
});

test('plugin tool layer: mind_find/mind_read use raw chatlog compatibility (read-only)', async () => {
  const { dshHome, file } = fixture();
  const svc = new MemoryService({ dshHome });
  const tools = Object.fromEntries(buildTools(svc).map(t => [t.name, t]));
  const before = fs.readFileSync(file);
  const out = await tools.mind_find.execute({ query: 'apple pie' }, { callId: 'c1', agent: { id: 's' } });
  assert.ok(out.includes('[ref 2026-12-20:3:s1]'));
  const ctx = await tools.mind_read.execute({ ref: '2026-12-20:3:s1', span: 1 }, { callId: 'c2', agent: { id: 's' } });
  assert.ok(ctx.includes('→ 2026-12-20 10:00:02｜对方｜apple pie is good'));
  assert.ok(ctx.includes('banana'));
  assert.ok(fs.readFileSync(file).equals(before));
});


test('raw chatlog security: safeSid rejects . / ..; sea traversal rejected; symlink escape rejected', () => {
  const { dshHome, dir } = fixture();
  assert.equal(chatSessionDir(dshHome, 'xiyue', '.'), null);
  assert.equal(chatSessionDir(dshHome, 'xiyue', '..'), null);
  assert.equal(findChat(dshHome, 'xiyue', { query: 'apple', sessionId: '..' }).total, 0);
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:..', 2).ok, false);

  assert.equal(chatRoot(dshHome, '../evil'), null);
  assert.equal(chatRoot(dshHome, '..'), null);
  assert.equal(findChat(dshHome, '../evil', { query: 'apple' }).total, 0);
  assert.equal(findChat(dshHome, '..', { query: 'apple' }).total, 0);
  assert.equal(readChat(dshHome, '../evil', '2026-12-20:1:s1', 2).ok, false);
  assert.equal(readChat(dshHome, '..', '2026-12-20:1:s1', 2).ok, false);
  assert.equal(chatStats(dshHome, '../evil').rows, 0);

  // Symlink session directory pointing outside the expected chat root must be refused.
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-outside-'));
  fs.writeFileSync(path.join(outside, '2026-12-20.jsonl'), JSON.stringify({ 时间: '2026-12-20 10:00:00', 侧: 'u', 序号: 1, 内容: 'outside secret apple' }) + '\n');
  const chatBase = path.join(dshHome, 'mind', 'seas', 'xiyue', 'chat');
  const link = path.join(chatBase, 'escape');
  fs.symlinkSync(outside, link);
  assert.equal(chatSessionDir(dshHome, 'xiyue', 'escape'), null);
  assert.equal(findChat(dshHome, 'xiyue', { query: 'apple', sessionId: 'escape' }).total, 0);
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:escape', 2).ok, false);
  assert.equal(chatStats(dshHome, 'xiyue').rows, 4); // symlink session not counted / no outside data
});

test('raw chatlog query case handling is consistent for single-word and multi-word queries', () => {
  const dshHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-case-'));
  const dir = path.join(dshHome, 'mind', 'seas', 'xiyue', 'chat', 's1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '2026-12-20.jsonl'), [
    JSON.stringify({ 时间: '2026-12-20 10:00:00', 侧: 'u', 序号: 1, 内容: 'Hello APPLE Pie' }),
    JSON.stringify({ 时间: '2026-12-20 10:00:01', 侧: 'a', 序号: 2, 内容: 'hello apple pie' }),
  ].join('\n') + '\n');
  for (const q of ['Apple', 'apple', 'APPLE']) {
    const f = findChat(dshHome, 'xiyue', { query: q });
    assert.equal(f.total, 2, q); assert.ok(f.words.every(w => w === w.toLowerCase()));
  }
  for (const q of ['Hello apple', 'hello APPLE', 'HELLO apple pie']) {
    const f = findChat(dshHome, 'xiyue', { query: q });
    assert.equal(f.total, 2, q);
    assert.equal(f.items[0].missing.length, 0);
    assert.ok(f.words.every(w => w === w.toLowerCase()));
  }
  const mixed = findChat(dshHome, 'xiyue', { query: 'Hello APPLE' });
  assert.equal(mixed.items.some(x => x.text === 'Hello APPLE Pie'), true);
  assert.equal(mixed.items.some(x => x.text === 'hello apple pie'), true);
});

test('raw chatlog security: seas/<sea> and chat root symlink escapes are rejected against trusted DSH_HOME', () => {
  const mkOutside = (label) => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-outside-' + label + '-'));
    const sdir = path.join(out, 's1'); fs.mkdirSync(sdir, { recursive: true });
    fs.writeFileSync(path.join(sdir, '2026-12-20.jsonl'), JSON.stringify({ 时间: '2026-12-20 10:00:00', 侧: 'u', 序号: 1, 内容: 'outside secret apple' }) + '\n');
    return out;
  };
  const checkRejected = (dshHome) => {
    assert.equal(findChat(dshHome, 'xiyue', { query: 'apple' }).total, 0);
    assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:s1', 2).ok, false);
    assert.equal(chatStats(dshHome, 'xiyue').rows, 0);
  };
  // seas/<sea> itself is an outside symlink
  const home1 = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-sea-'));
  fs.mkdirSync(path.join(home1, 'mind', 'seas'), { recursive: true });
  fs.symlinkSync(mkOutside('sea'), path.join(home1, 'mind', 'seas', 'xiyue'));
  checkRejected(home1);
  // chat root is an outside symlink (sea dir itself is normal)
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-root-'));
  fs.mkdirSync(path.join(home2, 'mind', 'seas', 'xiyue'), { recursive: true });
  fs.symlinkSync(mkOutside('chat'), path.join(home2, 'mind', 'seas', 'xiyue', 'chat'));
  checkRejected(home2);
  // normal directory/session still readable under the same boundary
  const { dshHome } = fixture();
  assert.equal(findChat(dshHome, 'xiyue', { query: 'apple' }).total, 3);
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:s1', 1).ok, true);
});

test('raw chatlog security: symlink files are refused at file level (outside and inside target)', () => {
  const { dshHome, dir } = fixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-chat-file-outside-'));
  const outsideFile = path.join(outside, '2026-12-22.jsonl');
  fs.writeFileSync(outsideFile, JSON.stringify({ 时间: '2026-12-22 10:00:00', 侧: 'u', 序号: 1, 内容: 'outside file apple' }) + '\n');
  fs.symlinkSync(outsideFile, path.join(dir, '2026-12-22.jsonl')); // file symlink escaping session dir
  fs.symlinkSync(path.join(dir, '2026-12-20.jsonl'), path.join(dir, '2026-12-23.jsonl')); // symlink file even if target is inside same session

  const f = findChat(dshHome, 'xiyue', { query: 'apple' });
  assert.equal(f.total, 3); // original 3 rows only (dates 21 file too -> 4? fixture has 4 rows total, 3 with apple)
  assert.equal(f.items.some(x => x.ref.startsWith('2026-12-22:')), false);
  assert.equal(f.items.some(x => x.ref.startsWith('2026-12-23:')), false);
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-22:1:s1', 2).ok, false);
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-23:1:s1', 2).ok, false);
  assert.equal(chatStats(dshHome, 'xiyue').rows, 4); // symlink files not counted
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:s1', 1).ok, true); // normal file still readable
});


test('raw chatlog security: fd path verification failure and missing O_NOFOLLOW both fail closed', () => {
  const { dshHome } = fixture();
  const origReadlink = fs.readlinkSync;
  fs.readlinkSync = function (p, ...a) { if (String(p).startsWith('/proc/self/fd/')) { const e = new Error('proc unavailable'); e.code = 'ENOENT'; throw e; } return origReadlink.call(fs, p, ...a); };
  try {
    // realpathSync(target) still works, but the reader must NOT fall back to checking target.
    assert.equal(findChat(dshHome, 'xiyue', { query: 'apple' }).total, 0);
    assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:s1', 1).ok, false);
    assert.equal(chatStats(dshHome, 'xiyue').rows, 0);
  } finally { fs.readlinkSync = origReadlink; }
  assert.equal(findChat(dshHome, 'xiyue', { query: 'apple' }).total, 3); // recovers after proc reading works again
  assert.equal(readChat(dshHome, 'xiyue', '2026-12-20:1:s1', 1).ok, true);
  assert.equal(supportsNoFollow(), true);
  assert.equal(supportsNoFollow({ O_RDONLY: 0 }), false);
  assert.equal(supportsNoFollow({ O_RDONLY: 0, O_NOFOLLOW: 0 }), false);
});
