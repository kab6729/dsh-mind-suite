#!/usr/bin/env node
// Owner-only admin CLI for DSH Mind Suite. Not exposed to model tools.
// Usage:
//   node bin/mind-admin.mjs verify
//   node bin/mind-admin.mjs recover
//   node bin/mind-admin.mjs approve <shareId> <idempotencyKey>
//   node bin/mind-admin.mjs reject <shareId> <idempotencyKey>
//   node bin/mind-admin.mjs delete <recordId> <expectedVersion> <idempotencyKey>
//   node bin/mind-admin.mjs sensitivity <recordId> <expectedVersion> <normal|sensitive|restricted|unknown> <idempotencyKey>
//   node bin/mind-admin.mjs migration-review <recordId> <targetScope> <sourceEntryId|-> <expectedVersion> <idempotencyKey>
// The admin entry must be provisioned by the owner in a 0600 config file (default entry id: admin).
import { MemoryService } from '../lib/service.js';
const [cmd, ...args] = process.argv.slice(2);
const entryId = process.env.DSH_MIND_ADMIN_ENTRY || 'admin';
const svc = new MemoryService({ dshHome: process.env.DSH_HOME, characterId: process.env.DSH_MIND_CHARACTER || 'xiyue' });
const ctx = { characterId: svc.characterId, entryId, actorId: 'owner-cli', sessionId: 'owner-cli' };
const j = (x) => console.log(JSON.stringify(x, null, 2));
try {
  if (cmd === 'verify') j(svc.verifyJournal(ctx));
  else if (cmd === 'recover') j(svc.recoverJournal(ctx));
  else if (cmd === 'approve') j(svc.shareApprove(ctx, { shareId: args[0], idempotencyKey: args[1] }));
  else if (cmd === 'reject') j(svc.shareReject(ctx, { shareId: args[0], idempotencyKey: args[1] }));
  else if (cmd === 'delete') j(svc.delete(ctx, { id: args[0], expectedVersion: Number(args[1]), idempotencyKey: args[2] }));
  else if (cmd === 'sensitivity') j(svc.updateSensitivity(ctx, { id: args[0], expectedVersion: Number(args[1]), sensitivity: args[2], idempotencyKey: args[3] }));
  else if (cmd === 'migration-review') j(svc.migrationReview(ctx, { items: [{ recordId: args[0], targetScope: args[1], sourceEntryId: args[2] === '-' ? null : args[2], expectedVersion: Number(args[3]) }], idempotencyKey: args[4] }));
  else if (cmd === 'export') j(svc.export(ctx, { outDir: args[0], since: args[1] ? Number(args[1]) : undefined, idempotencyKey: args[2] }));
  else if (cmd === 'backup') j(svc.backup(ctx, { outDir: args[0], idempotencyKey: args[1] }));
  else if (cmd === 'verify-backup') j(svc.verify(ctx, { manifestPath: args[0] }));
  else if (cmd === 'rollback') j(svc.rollback(ctx, { manifestPath: args[0], idempotencyKey: args[1] }));
  else if (cmd === 'import') j(svc.import(ctx, { manifestPath: args[0], dryRun: args[1] !== 'apply', idempotencyKey: args[2] }));
  else if (cmd === 'migrate-legacy') j(svc.migrateLegacy(ctx, { sea: args[0] || 'xiyue', dryRun: args[1] !== 'apply', idempotencyKey: args[2] }));
  else if (cmd === 'conflicts') j(svc.conflictList(ctx, {}));
  else if (cmd === 'resolve-conflict') j(svc.conflictResolve(ctx, { conflictId: args[0], action: args[1], expectedVersions: args[2] ? JSON.parse(args[2]) : {}, reason: args[3] || '', idempotencyKey: args[4] }));
  else { console.error('unknown command: ' + cmd); process.exitCode = 2; }
} catch (e) { console.error(JSON.stringify({ code: e.code || 'E_INTERNAL', message: e.message })); process.exitCode = 1; }
