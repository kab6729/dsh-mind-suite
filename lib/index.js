// DSH Mind Suite — Cordis adapter (tools compatibility layer).
// Code fixes: idempotency/locking/revisions/non-destructive consolidation; disabled installed plugin is NOT touched.
import { MemoryService } from './service.js';
import { findChat, readChat } from './chatlog.js';

export const name = 'dsh-mind-suite';
export const inject = ['tools'];

const outputText = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] };

function ctxOf(exec, svc) {
  const sid = exec && exec.agent && exec.agent.id ? String(exec.agent.id) : '';
  return { characterId: svc.characterId, entryId: 'dsh-main', actorId: sid || 'unknown', sessionId: sid || '' };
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
      parameters: { type: 'object', additionalProperties: false, properties: {
        query: { type: 'string' }, top_n: { type: 'number' },
        types: { type: 'array', items: { type: 'string' } }, tags: { type: 'array', items: { type: 'string' } },
        timeFrom: { type: 'number' }, timeTo: { type: 'number' },
      }, required: ['query'] },
      output: outputText,
      async execute(args, exec) {
        const filters = {}; if (args.types) filters.types = args.types; if (args.tags) filters.tags = args.tags; if (args.timeFrom != null) filters.timeFrom = args.timeFrom; if (args.timeTo != null) filters.timeTo = args.timeTo;
        const r = svc.recall(ctxOf(exec, svc), { query: args.query, topN: args.top_n || 5, filters });
        if (!r.items.length) return '识海里没有直接相关的记忆。';
        return `关于「${args.query}」，找到 ${r.items.length} 条：\n` + r.items.map(x => `· [${x.score.toFixed(2)}] ${x.record.content.slice(0, 120)}`).join('\n');
      },
    },
    {
      name: 'mind_find',
      description: '（旧版兼容）在自己的原文柜子里按原话查找（只读，不写原文柜）。query 照字面找；from/to 按日期；返回的 ref 交给 mind_read 看上下文。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        query: { type: 'string' },
        from: { type: 'string' }, to: { type: 'string' },
        session_id: { type: 'string' },
        limit: { type: 'number' }, offset: { type: 'number' },
      } },
      output: outputText,
      async execute(args, exec) {
        const sea = process.env.DSH_MIND_SEA || svc.characterId;
        const r = findChat(svc.dshHome, sea, { query: args.query || '', from: args.from || '', to: args.to || '', sessionId: args.session_id || '', limit: args.limit, offset: args.offset });
        if (!r.items.length) return `没翻到。`;
        const head = `翻到 ${r.total} 条，这一页 ${r.items.length} 条${r.remaining ? `，还有 ${r.remaining} 条` : ''}：`;
        return [head, ...r.items.map(it => `· ${it.time}｜${it.side}｜${it.text}${it.missing.length ? `　没中：${it.missing.join('、')}` : ''}　[ref ${it.ref}]`)].join('\n');
      },
    },
    {
      name: 'mind_read',
      description: '（旧版兼容）按 mind_find 返回的 ref，读取那一刻前后各几句原话（只读原文柜）。',
      parameters: { type: 'object', additionalProperties: false, properties: { ref: { type: 'string' }, span: { type: 'number' } }, required: ['ref'] },
      output: outputText,
      async execute(args, exec) {
        const sea = process.env.DSH_MIND_SEA || svc.characterId;
        const r = readChat(svc.dshHome, sea, args.ref, Math.min(Math.max(Number(args.span) || 2, 1), 10));
        if (!r.ok) return r.error;
        return r.rows.map(x => `${x.here ? '→' : ' '} ${x.time}｜${x.side}｜${x.text}`).join('\n');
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
    {
      name: 'mind_update',
      description: '更新一条记忆的可编辑字段（内容/标签/置信度/重要性等），需要 expectedVersion 与幂等键。',
      parameters: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, expectedVersion: { type: 'number' }, patch: { type: 'object' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['id','expectedVersion','patch'] },
      output: outputText,
      async execute(args, exec) { const r = svc.update(ctxOf(exec, svc), { id: args.id, expectedVersion: args.expectedVersion, patch: args.patch, reason: args.reason, idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.record); },
    },
    {
      name: 'mind_revise',
      description: '更正一条记忆（严格字段白名单；不能改 privacyScope/sourceEntryId/sensitivity/type/status），需要 expectedVersion。',
      parameters: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, expectedVersion: { type: 'number' }, patch: { type: 'object' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['id','expectedVersion','patch'] },
      output: outputText,
      async execute(args, exec) { const r = svc.revise(ctxOf(exec, svc), { id: args.id, expectedVersion: args.expectedVersion, patch: args.patch, reason: args.reason, idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.record); },
    },
    {
      name: 'mind_classify',
      description: '设置记忆类型标签（不改变内容）。',
      parameters: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, expectedVersion: { type: 'number' }, types: { type: 'array', items: { type: 'string' } }, idempotency_key: { type: 'string' } }, required: ['id','expectedVersion','types'] },
      output: outputText,
      async execute(args, exec) { const r = svc.classify(ctxOf(exec, svc), { id: args.id, expectedVersion: args.expectedVersion, type: args.types, idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.record); },
    },
    {
      name: 'mind_archive',
      description: '归档一条记忆（不删除正文，可恢复）。',
      parameters: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, expectedVersion: { type: 'number' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['id','expectedVersion'] },
      output: outputText,
      async execute(args, exec) { const r = svc.archive(ctxOf(exec, svc), { id: args.id, expectedVersion: args.expectedVersion, reason: args.reason, idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.record); },
    },
    {
      name: 'mind_restore',
      description: '恢复已归档记忆。',
      parameters: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, expectedVersion: { type: 'number' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['id','expectedVersion'] },
      output: outputText,
      async execute(args, exec) { const r = svc.restore(ctxOf(exec, svc), { id: args.id, expectedVersion: args.expectedVersion, reason: args.reason, idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.record); },
    },
    {
      name: 'mind_relate',
      description: '建立两条记忆之间的关系（关系变更不写 MemoryRevision）。',
      parameters: { type: 'object', additionalProperties: false, properties: { fromId: { type: 'string' }, toId: { type: 'string' }, relationType: { type: 'string' }, directed: { type: 'boolean' }, weight: { type: 'number' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['fromId','toId'] },
      output: outputText,
      async execute(args, exec) { const r = svc.relate(ctxOf(exec, svc), { fromId: args.fromId, toId: args.toId, relationType: args.relationType || 'related_to', directed: !!args.directed, weight: args.weight, reason: args.reason || '', idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.relation); },
    },
    {
      name: 'mind_unlink',
      description: '移除一条关系（标记 removed，不物理删除）。',
      parameters: { type: 'object', additionalProperties: false, properties: { relationId: { type: 'string' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['relationId'] },
      output: outputText,
      async execute(args, exec) { const r = svc.unlink(ctxOf(exec, svc), { relationId: args.relationId, reason: args.reason || '', idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.relation); },
    },
    {
      name: 'mind_graph',
      description: '从指定记忆出发查询关系图（最多 3 跳，纯读取）。',
      parameters: { type: 'object', additionalProperties: false, properties: { startIds: { type: 'array', items: { type: 'string' } }, depth: { type: 'number' }, relationTypes: { type: 'array', items: { type: 'string' } } }, required: ['startIds'] },
      output: outputText,
      async execute(args, exec) { const r = svc.graphQuery(ctxOf(exec, svc), { startIds: args.startIds, depth: args.depth ?? 2, relationTypes: args.relationTypes || null }); return JSON.stringify(r); },
    },
    {
      name: 'mind_timeline',
      description: '按时间线查看记忆（纯读取）。',
      parameters: { type: 'object', additionalProperties: false, properties: { from: { type: 'number' }, to: { type: 'number' }, types: { type: 'array', items: { type: 'string' } }, limit: { type: 'number' } } },
      output: outputText,
      async execute(args, exec) { const r = svc.timeline(ctxOf(exec, svc), args); return JSON.stringify(r); },
    },
    {
      name: 'mind_deduplicate',
      description: '查找相似的可合并记忆（只给候选，不改数据）。',
      parameters: { type: 'object', additionalProperties: false, properties: { threshold: { type: 'number' } } },
      output: outputText,
      async execute(args, exec) { return JSON.stringify(svc.deduplicate(ctxOf(exec, svc), { threshold: args.threshold || 0.78 })); },
    },
    {
      name: 'mind_share_propose',
      description: '申请把一条自己的私有记忆共享（只创建 candidate，需 owner 审批）。',
      parameters: { type: 'object', additionalProperties: false, properties: { sourceMemoryId: { type: 'string' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['sourceMemoryId'] },
      output: outputText,
      async execute(args, exec) { const r = svc.sharePropose(ctxOf(exec, svc), { sourceMemoryId: args.sourceMemoryId, reason: args.reason || '', idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.share); },
    },
    {
      name: 'mind_share_revoke',
      description: '撤回自己发起的共享（撤回后 shared 记录不可读）。',
      parameters: { type: 'object', additionalProperties: false, properties: { shareId: { type: 'string' }, reason: { type: 'string' }, idempotency_key: { type: 'string' } }, required: ['shareId'] },
      output: outputText,
      async execute(args, exec) { const r = svc.shareRevoke(ctxOf(exec, svc), { shareId: args.shareId, reason: args.reason || '', idempotencyKey: idemOf(args, exec) }); return JSON.stringify(r.share); },
    },
    {
      name: 'mind_access_check',
      description: '查看当前工具入口对某类操作的权限（只读）。',
      parameters: { type: 'object', additionalProperties: false, properties: { operation: { type: 'string' }, scope: { type: 'string' } } },
      output: outputText,
      async execute(args, exec) { return JSON.stringify(svc.accessCheck(ctxOf(exec, svc), { operation: args.operation || 'read', scope: args.scope })); },
    },
  ];
}

export function apply(ctx) {
  const svc = new MemoryService({ dshHome: process.env.DSH_HOME || undefined, characterId: process.env.DSH_MIND_CHARACTER || 'xiyue' });
  // The tool layer always uses the fixed dsh-main entry. Owner/admin entries are provisioned only
  // via owner-only config and are NOT reachable from model tools.
  for (const def of buildTools(svc)) ctx.tools.register(def);
}
