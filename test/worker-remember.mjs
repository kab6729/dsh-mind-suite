import { MemoryService, DEFAULT_ENTRIES } from '../lib/service.js';
const n = process.argv[2] || '0';
const svc = new MemoryService({ dshHome: process.env.TEST_HOME });
svc.setConfig({ characterId: 'xiyue', entries: { ...DEFAULT_ENTRIES, admin: DEFAULT_ENTRIES.admin } });
const r = svc.remember({ characterId: 'xiyue', entryId: 'dsh-main', actorId: 'worker' + n, sessionId: 's' + n }, { content: 'parallel ' + n, type: ['Semantic'], sourceType: 'user_statement', idempotencyKey: 'w-' + n });
console.log(r.record.id);
