import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { applyPeace, readPeace } from '../api/peace.js';

function fakeRedis() {
  const h = new Map(), hash = (k) => (h.has(k) ? h.get(k) : (h.set(k, new Map()), h.get(k)));
  const run = ([c, k, f, v]) => {
    if (c === 'HGETALL') return [...hash(k)].flat();
    if (c === 'HSET') { hash(k).set(f, v); return 1; }
    if (c === 'HDEL') return hash(k).delete(f) ? 1 : 0;
    throw new Error('cmd ' + c);
  };
  return async (_u, init) => ({ ok: true, json: async () => JSON.parse(init.body).map((c) => ({ result: run(c) })) });
}
const conf = { url: 'https://x', token: 't' };
const battle = (contributions, x = {}) => ({ id: 'w1-A', title: 'Rome', date: '2026-12-29', service: 'naval', result: 'Victory', contributions, ...x });

test('ajout, sync, retrait : les dégâts passés restent', async () => {
  const f = fakeRedis();
  await applyPeace(conf, { action: 'add', member: { id: 'p1', name: 'Un', role: 'Chef' } }, f, 1);
  await applyPeace(conf, { action: 'add', member: { id: 'p2', name: 'Deux' } }, f, 2);
  await applyPeace(conf, { action: 'sync', members: [{ id: 'p1', name: 'Un', level: 47, strength: 132, careerDamage: 10 }, { id: 'p9', name: 'Intrus' }], battles: [battle([{ memberId: 'p1', name: 'Un', damage: 5 }, { memberId: 'p2', name: 'Deux', damage: 7 }])] }, f, 3);
  let s = await readPeace(conf, false, f);
  assert.deepEqual(s.members.map((m) => [m.id, m.role, m.level]), [['p1', 'Chef', 47], ['p2', '', null]]);
  assert.equal(s.updatedAt, 3);
  assert.equal(s.battles[0].url, 'https://parlamentum.org/wars/w1');
  assert.equal(s.battles[0].side, 'Attacker');
  await applyPeace(conf, { action: 'remove', id: 'p2' }, f);
  await applyPeace(conf, { action: 'sync', members: [], battles: [battle([{ memberId: 'p1', name: 'Un', damage: 6 }])] }, f, 4);
  s = await readPeace(conf, false, f);
  assert.deepEqual(s.battles[0].contributions.map((c) => [c.memberId, c.damage]), [['p1', 6], ['p2', 7]]);
  await applyPeace(conf, { action: 'add', member: { id: 'p1', name: 'Un' } }, f, 9);
  s = await readPeace(conf, false, f);
  assert.deepEqual([s.members[0].role, s.members[0].level, s.members[0].addedAt], ['Chef', 47, 1]);
});

test('une bataille masquée le reste après une sync, et ne sort pas en public', async () => {
  const f = fakeRedis(), sync = { action: 'sync', members: [], battles: [battle([])] };
  await applyPeace(conf, sync, f); await applyPeace(conf, { action: 'hide', id: 'w1-A' }, f); await applyPeace(conf, sync, f);
  assert.equal((await readPeace(conf, false, f)).battles.length, 0);
  assert.equal((await readPeace(conf, true, f)).battles[0].hidden, true);
  await applyPeace(conf, { action: 'show', id: 'w1-A' }, f);
  assert.equal((await readPeace(conf, false, f)).battles.length, 1);
});

test('données invalides refusées', async () => {
  const f = fakeRedis();
  for (const b of [{}, { action: 'add', member: { id: 'a b', name: 'x' } }, { action: 'sync', members: [], battles: [battle([{ memberId: 'p1', damage: -1 }])] }, { action: 'sync', members: [], battles: [battle([], { id: 'w1-X' })] }])
    await assert.rejects(applyPeace(conf, b, f), { status: 400 });
});

test('lecture publique, écriture avec le code', async () => {
  Object.assign(process.env, { FORGE_KEY: 'k', KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 't' });
  const old = globalThis.fetch; globalThis.fetch = fakeRedis();
  const call = async (method, headers = {}, body) => { const r = { setHeader() {}, status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; }, end() {} }; await handler({ method, headers, body }, r); return r; };
  const add = { action: 'add', member: { id: 'p1', name: 'Un' } };
  assert.equal((await call('GET')).code, 200);
  assert.equal((await call('GET', { 'x-forge-key': 'faux' })).code, 401);
  assert.equal((await call('POST', {}, add)).code, 401);
  assert.equal((await call('POST', { 'x-forge-key': 'k' }, add)).body.members.length, 1);
  globalThis.fetch = old;
});
