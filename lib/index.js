// DSH Mind Suite — Cordis adapter (tools compatibility layer).
// Code fixes: idempotency/locking/revisions/non-destructive consolidation; disabled installed plugin is NOT touched.
import { MemoryService } from './service.js';

export const name = 'dsh-mind-suite';
export const inject = ['tools'];

const outputText = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] };

function ctxOf(exec, svc) {
  const sid = exec && exec.agent && exec.agent.id ? String(exec.agent.id) : '';
  return { characterId: svc.characterId, entryId: process.env.DSH_MIND_ENTRY || 'dsh-main', actorId: sid || 'unknown', sessionId: sid || '' };
}
function idemOf(args, exec) {
  return (args && typeof args.idempotency_key === 'string' && args.idempotency_key) || (exec && exec.callId ? String(exec.callId) : '');
}

export function buildTools(svc) {
  return [
    {
      name: 'mind_remember',
      description: '记住一条长期记忆（写入 Mind Suite v2）。所有写入需要幂等键（工具自动使用 callId；也可传 idempotency_key）。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        text: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } },
        type: { type: 'array', items: { type: 'string' } },
        sourceType: { type: 'string', enum: ['user_statement','observed_event','external_source','model_inference','user_import','system_generated','unknown'] },
        privacyScope: { type: 'string', enum: ['entry','shared','system'] },
        idempotency_key: { type: 'string' },
      }, required: ['text'] },
      output: outputText,
      async execute(args, exec) {
        const c = ctxOf(exec, svc);
        const r = svc.remember(c, { content: args.text, tags: args.tags || [], type: args.type || [], sourceType: args.sourceType || 'unknown', privacyScope: args.privacyScope || 'entry', idempotencyKey: idemOf(args, exec) });
        return `记下了（${r.record.id}，v${r.record.version}，revision ${r.revisionId}）`;
      },
    },
    {
      name: 'mind_recall',
      description: '按话题检索相关长期记忆。纯读取，不修改权重/时间/命中数。',
      parameters: { type: 'object', additionalProperties: false, properties: { query: { type: 'string' }, top_n: { type: 'number' } }, required: ['query'] },
      output: outputText,
      async execute(args, exec) {
        const r = svc.recall(ctxOf(exec, svc), { query: args.query, topN: args.top_n || 5 });
        if (!r.items.length) return '识海里没有直接相关的记忆。';
        return `关于「${args.query}」，找到 ${r.items.length} 条：\n` + r.items.map(x => `· [${x.score.toFixed(2)}] ${x.record.content.slice(0, 120)}`).join('\n');
      },
    },
    {
      name: 'mind_find',
      description: '按文本/类型/标签/时间查找记忆摘要（纯读取）。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        text: { type: 'string' }, types: { type: 'array', items: { type: 'string' } }, tags: { type: 'array', items: { type: 'string' } },
        timeFrom: { type: 'number' }, timeTo: { type: 'number' }, limit: { type: 'number' }, offset: { type: 'number' },
      } },
      output: outputText,
      async execute(args, exec) {
        const r = svc.find(ctxOf(exec, svc), args);
        return `找到 ${r.total} 条：\n` + r.items.map(x => `· ${x.id}｜${x.privacyScope}｜${x.snippet}`).join('\n');
      },
    },
    {
      name: 'mind_read',
      description: '按记录 id 读取一条记忆（纯读取）。',
      parameters: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, includeArchived: { type: 'boolean' } }, required: ['id'] },
      output: outputText,
      async execute(args, exec) {
        const r = svc.read(ctxOf(exec, svc), { id: args.id, includeArchived: !!args.includeArchived });
        return JSON.stringify(r.record);
      },
    },
    {
      name: 'mind_diary_write',
      description: '写一条 Mind 日记（MemoryRecord type=Diary）。',
      parameters: { type: 'object', additionalProperties: false, properties: { content: { type: 'string' }, mood: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['content'] },
      output: outputText,
      async execute(args, exec) {
        const r = svc.diaryWrite(ctxOf(exec, svc), { content: args.content, mood: args.mood, sourceType: 'system_generated', privacyScope: 'entry', idempotencyKey: idemOf(args, exec) });
        return `日记写下了（${r.record.id}）`;
      },
    },
    {
      name: 'mind_diary_read',
      description: '读取最近的 Mind 日记。',
      parameters: { type: 'object', additionalProperties: false, properties: { limit: { type: 'number' } } },
      output: outputText,
      async execute(args, exec) {
        const r = svc.diaryRead(ctxOf(exec, svc), { limit: args.limit || 20 });
        if (!r.items.length) return '日记本还是空的。';
        return r.items.map(x => '· ' + (x.content || '')).join('\n');
      },
    },
    {
      name: 'mind_stats',
      description: '看记忆统计（按可见范围）。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: outputText,
      async execute(args, exec) { return JSON.stringify(svc.stats(ctxOf(exec, svc))); },
    },
    {
      name: 'mind_consolidate',
      description: '非破坏式巩固：默认 dry-run 只给候选；apply=true 需显式 groups 和每条记录的 expected_versions（工具自动使用 callId 作为幂等键）。从不删除原记录。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        apply: { type: 'boolean' },
        groups: { type: 'array', items: { type: 'object' } },
        expected_versions: { type: 'object' },
        idempotency_key: { type: 'string' },
      } },
      output: outputText,
      async execute(args, exec) {
        const c = ctxOf(exec, svc);
        if (!args.apply) { const r = svc.consolidate(c, {}); return JSON.stringify(r); }
        const r = svc.consolidate(c, { apply: true, groups: args.groups || [], expectedVersions: args.expected_versions || {}, idempotencyKey: idemOf(args, exec) });
        return JSON.stringify(r);
      },
    },
  ];
}

export function apply(ctx) {
  const svc = new MemoryService({ dshHome: process.env.DSH_HOME || undefined, characterId: process.env.DSH_MIND_CHARACTER || 'xiyue' });
  for (const def of buildTools(svc)) ctx.tools.register(def);
}
