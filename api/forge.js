// Forge commune — serveur partagé de l'onglet « Forge » de Parlamentum Brain.
// Une fonction Vercel, sans dépendance. Données dans Upstash Redis (intégration Vercel « Upstash for Redis »).
//
// Variables d'environnement (Vercel → Settings → Environment Variables) :
//   FORGE_KEY                    code d'équipe (n'importe quelle longueur), à donner aux partenaires
//   KV_REST_API_URL / KV_REST_API_TOKEN            (créées par l'intégration Upstash)
//   ou UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
//
// GET  /api/forge                      → { partners, batches, shares, upgrades, rev }
// POST /api/forge  { ops: [...] }      → applique les opérations puis renvoie l'état
//   op : { op: 'set' | 'merge' | 'delete', coll: 'partners' | 'batches' | 'shares' | 'upgrades', id, data? }
// En-tête obligatoire : x-forge-key: <FORGE_KEY>
// En-tête facultatif : x-forge-space: <espace> (a-z, 0-9, -, 24 max) pour séparer les données d'un autre jeu (ex. « rr »).

const COLLS = ['partners', 'batches', 'shares', 'upgrades'];
const MAX_OPS = 50, MAX_DOC = 4000, MAX_DOCS = 5000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Champs permis par collection (tout le reste est ignoré). */
const FIELDS = {
  partners: { name: 'str', order: 'num', playerId: 'str' },
  batches: { name: 'str', tier: 'num', price: 'num', produced: 'num', note: 'str', createdAt: 'num', by: 'str', companyId: 'str', start: 'obj', end: 'obj', closed: 'bool', buyer: 'str' },
  shares: { batchId: 'str', partnerId: 'str', iron: 'num', sent: 'num', sentAt: 'num', by: 'str', paid: 'num', paidAt: 'num', given: 'num', givenAt: 'num' },
  // Montées de niveau de l'usine : coût partagé entre partenaires ; part = { idPartenaire: or déjà versé }
  upgrades: { level: 'num', cost: 'num', buyer: 'str', part: 'obj', note: 'str', createdAt: 'num', by: 'str' },
};

export function clean(coll, data) {
  const spec = FIELDS[coll], out = {};
  for (const [k, t] of Object.entries(spec)) {
    if (!(k in (data ?? {}))) continue;
    const v = data[k];
    if (v === null) out[k] = null;
    else if (t === 'str' && typeof v === 'string') out[k] = v.slice(0, 200);
    else if (t === 'num' && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (t === 'bool' && typeof v === 'boolean') out[k] = v;
    else if (t === 'obj' && typeof v === 'object' && !Array.isArray(v)) out[k] = v;
  }
  return out;
}

export function sameKey(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function redisConf(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

/** Plusieurs commandes Redis en un aller-retour (API REST d'Upstash). */
export async function redis(conf, cmds, fetchImpl = fetch) {
  const r = await fetchImpl(`${conf.url}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  const out = await r.json();
  return out.map((x) => { if (x.error) throw new Error(x.error); return x.result; });
}

const SPACE = /^[a-z0-9-]{1,24}$/;
/** Préfixe des clés : « forge: » (espace par défaut, données existantes) ou « forge:<espace>: ». */
export const prefixOf = (space) => (space && SPACE.test(space) ? `forge:${space}:` : 'forge:');
export const parseHash = (arr) => { const o = {}; for (let i = 0; i + 1 < (arr?.length ?? 0); i += 2) { try { o[arr[i]] = JSON.parse(arr[i + 1]); } catch { /* ignorer */ } } return o; };

export async function readState(conf, fetchImpl, space = '') {
  const pre = prefixOf(space), key = (c) => pre + c;
  const [p, b, s, u, rev] = await redis(conf, [...COLLS.map((c) => ['HGETALL', key(c)]), ['GET', pre + 'rev']], fetchImpl);
  return { partners: parseHash(p), batches: parseHash(b), shares: parseHash(s), upgrades: parseHash(u), rev: Number(rev) || 0 };
}

export async function applyOps(conf, ops, fetchImpl, space = '') {
  const pre = prefixOf(space), key = (c) => pre + c;
  if (!Array.isArray(ops) || !ops.length || ops.length > MAX_OPS) throw Object.assign(new Error('ops : 1 à 50 opérations'), { status: 400 });
  for (const o of ops) {
    if (!COLLS.includes(o?.coll) || !ID.test(String(o?.id ?? '')) || !['set', 'merge', 'delete'].includes(o?.op)) throw Object.assign(new Error('opération invalide'), { status: 400 });
  }
  // Fusions : relire les documents concernés
  const merges = ops.filter((o) => o.op === 'merge');
  const current = merges.length ? await redis(conf, merges.map((o) => ['HGET', key(o.coll), o.id]), fetchImpl) : [];
  const cur = new Map(merges.map((o, i) => [`${o.coll}/${o.id}`, current[i] ? JSON.parse(current[i]) : {}]));
  const cmds = [];
  for (const o of ops) {
    if (o.op === 'delete') { cmds.push(['HDEL', key(o.coll), o.id]); continue; }
    const base = o.op === 'merge' ? cur.get(`${o.coll}/${o.id}`) ?? {} : {};
    const doc = { ...base, ...clean(o.coll, o.data), updatedAt: Date.now() };
    const json = JSON.stringify(doc);
    if (json.length > MAX_DOC) throw Object.assign(new Error('document trop grand'), { status: 413 });
    cur.set(`${o.coll}/${o.id}`, doc);
    cmds.push(['HSET', key(o.coll), o.id, json]);
  }
  const lens = await redis(conf, COLLS.map((c) => ['HLEN', key(c)]), fetchImpl);
  if (lens.reduce((a, n) => a + Number(n || 0), 0) > MAX_DOCS) throw Object.assign(new Error('base pleine'), { status: 507 });
  cmds.push(['INCR', pre + 'rev']);
  await redis(conf, cmds, fetchImpl);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-forge-key, x-forge-space');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const expected = process.env.FORGE_KEY;
  if (!expected || expected.length < 1) return res.status(500).json({ error: 'FORGE_KEY manquant sur le serveur' });
  if (!sameKey(String(req.headers['x-forge-key'] ?? ''), expected)) return res.status(401).json({ error: 'code d’équipe invalide' });
  const space = String(req.headers['x-forge-space'] ?? '').toLowerCase();
  if (space && !SPACE.test(space)) return res.status(400).json({ error: 'espace invalide' });
  const conf = redisConf();
  if (!conf) return res.status(500).json({ error: 'base Redis non configurée (intégration Upstash)' });
  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {};
      await applyOps(conf, body.ops, undefined, space);
    } else if (req.method !== 'GET') return res.status(405).json({ error: 'méthode non permise' });
    return res.status(200).json(await readState(conf, undefined, space));
  } catch (e) {
    return res.status(e.status ?? 500).json({ error: e.message ?? 'erreur' });
  }
}
