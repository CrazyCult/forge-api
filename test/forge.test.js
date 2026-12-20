import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { applyOps, clean, readState } from '../api/forge.js';

/** Faux Redis REST en mémoire (pipeline Upstash). */
function fakeRedis() {
  const h = new Map(); let rev = 0;
  const hash = (k) => (h.has(k) ? h.get(k) : (h.set(k, new Map()), h.get(k)));
  const run = ([c, k, f, v]) => {
    if (c === 'HGETALL') return [...hash(k)].flat();
    if (c === 'HGET') return hash(k).get(f) ?? null;
    if (c === 'HSET') { hash(k).set(f, v); return 1; }
    if (c === 'HDEL') return hash(k).delete(f) ? 1 : 0;
    if (c === 'HLEN') return hash(k).size;
    if (c === 'GET') return String(rev);
    if (c === 'INCR') return ++rev;
    throw new Error('cmd ' + c);
  };
  return async (_url, init) => ({ ok: true, json: async () => JSON.parse(init.body).map((cmd) => ({ result: run(cmd) })) });
}
const conf = { url: 'https://x', token: 't' };

test('clean garde seulement les champs connus et typés', () => {
  assert.deepEqual(clean('shares', { iron: 20000, sent: 'x', hack: 1, batchId: 'b1' }), { iron: 20000, batchId: 'b1' });
});

test('set, merge, delete et lecture', async () => {
  const f = fakeRedis();
  await applyOps(conf, [{ op: 'set', coll: 'partners', id: 'erylios', data: { name: 'Erylios', order: 0 } }, { op: 'set', coll: 'shares', id: 'b1_erylios', data: { batchId: 'b1', partnerId: 'erylios', iron: 20000, sent: 0 } }], f);
  await applyOps(conf, [{ op: 'merge', coll: 'shares', id: 'b1_erylios', data: { sent: 2000, by: 'Erylios' } }], f);
  let s = await readState(conf, f);
  assert.equal(s.partners.erylios.name, 'Erylios');
  assert.equal(s.shares.b1_erylios.iron, 20000);
  assert.equal(s.shares.b1_erylios.sent, 2000);
  assert.equal(s.rev, 2);
  await applyOps(conf, [{ op: 'delete', coll: 'shares', id: 'b1_erylios' }], f);
  s = await readState(conf, f);
  assert.equal(s.shares.b1_erylios, undefined);
});

test('opérations invalides refusées', async () => {
  const f = fakeRedis();
  await assert.rejects(() => applyOps(conf, [{ op: 'set', coll: 'users', id: 'x', data: {} }], f), /invalide/);
  await assert.rejects(() => applyOps(conf, [{ op: 'set', coll: 'partners', id: '../x', data: {} }], f), /invalide/);
  await assert.rejects(() => applyOps(conf, [], f), /1 à 50/);
});

test('le code d’équipe est obligatoire', async () => {
  process.env.FORGE_KEY = 'un-code-tres-long';
  const res = { h: {}, code: 0, body: null, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; } };
  await handler({ method: 'GET', headers: { 'x-forge-key': 'faux' } }, res);
  assert.equal(res.code, 401);
  await handler({ method: 'OPTIONS', headers: {} }, res);
  assert.equal(res.code, 204);
  assert.equal(res.h['Access-Control-Allow-Origin'], '*');
});

test('montées de niveau et remboursements', async () => {
  const f = fakeRedis();
  await applyOps(conf, [{ op: 'set', coll: 'upgrades', id: 'u9', data: { level: 9, cost: 300, buyer: 'e', part: { e: 100, c: 0, j: 0 }, hack: 1 } }, { op: 'set', coll: 'shares', id: 's', data: { paid: 25, paidAt: 1 } }], f);
  const s = await readState(conf, f);
  assert.deepEqual({ level: s.upgrades.u9.level, cost: s.upgrades.u9.cost, part: s.upgrades.u9.part, hack: s.upgrades.u9.hack }, { level: 9, cost: 300, part: { e: 100, c: 0, j: 0 }, hack: undefined });
  assert.equal(s.shares.s.paid, 25);
});

test('espaces séparés (x-forge-space)', async () => {
  const f = fakeRedis();
  await applyOps(conf, [{ op: 'set', coll: 'partners', id: 'a', data: { name: 'Parla' } }], f);
  await applyOps(conf, [{ op: 'set', coll: 'partners', id: 'b', data: { name: 'Rival' } }], f, 'rr');
  const d = await readState(conf, f), r = await readState(conf, f, 'rr');
  assert.deepEqual(Object.keys(d.partners), ['a']);
  assert.deepEqual(Object.keys(r.partners), ['b']);
});
