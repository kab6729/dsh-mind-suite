import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vec = JSON.parse(fs.readFileSync(path.join(root, 'docs/M1M2/principal-v1-test-vectors.json'), 'utf8'));
const pubKey = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(vec.publicKey.rawHex, 'hex')]), format: 'der', type: 'spki' });
const domain = Buffer.from(vec.domainSeparator, 'utf8');
const canonical = (o) => JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])));
const hasUnpairedSurrogate = (s) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c >= 0xd800 && c <= 0xdbff) { const n = s.charCodeAt(i + 1); if (!(n >= 0xdc00 && n <= 0xdfff)) return true; i++; } else if (c >= 0xdc00 && c <= 0xdfff) return true; } return false; };

test('principal v1 vectors: signatures, canonical bytes, invalid boundaries and validity classification', () => {
  assert.equal(vec.domainSeparator, 'DSH-MIND-SUITE-PRINCIPAL-V1\n');
  for (const v of vec.vectors) {
    const cbytes = Buffer.from(v.canonicalJson, 'utf8');
    const signed = Buffer.concat([domain, cbytes]);
    const sig = Buffer.from(v.signatureBase64Url, 'base64url');
    assert.equal(crypto.verify(null, signed, pubKey, sig), true, v.id);
    assert.equal(Buffer.from(v.signedBytesBase64, 'base64url').equals(signed), true, v.id + ' signed bytes');
    const parts = v.token.split('.'); assert.equal(parts[0], 'v1'); assert.equal(parts[1], cbytes.toString('base64url')); assert.equal(parts[2], v.signatureBase64Url);
    assert.equal(canonical(v.claims), v.canonicalJson);
  }
  const byId = Object.fromEntries(vec.vectors.map(v => [v.id, v]));
  for (const inv of vec.invalidVectors) {
    if (inv.expected === 'E_SIGNATURE') {
      const signed = Buffer.concat([domain, Buffer.from(canonical(inv.claims), 'utf8')]);
      assert.equal(crypto.verify(null, signed, pubKey, Buffer.from(inv.signatureBase64Url, 'base64url')), false, inv.id);
    } else if (inv.expected === 'E_INVALID_UTF16') {
      assert.equal(hasUnpairedSurrogate(inv.claims.actorId), true, inv.id);
    } else if (inv.expected === 'E_INTEGER_RANGE') {
      assert.equal(Number.isSafeInteger(inv.claims.iat), false, inv.id);
    } else assert.fail('unknown expected: ' + inv.expected);
  }
  for (const vv of vec.validityVectors) {
    const v = byId[vv.vectorId]; const now = vv.evaluationNow;
    const got = now < v.claims.iat ? 'E_NOT_YET_VALID' : now >= v.claims.exp ? 'E_EXPIRED' : 'valid';
    assert.equal(got, vv.expected, vv.id);
  }
});
