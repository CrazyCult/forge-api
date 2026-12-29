// Vérification sans code d'équipe : dit seulement si le serveur est configuré (aucune donnée, aucun secret).
/** Version des données : 2 = acheteur du fer, remboursements, montées de niveau ; 3 = fer apporté ; 4 = espaces (x-forge-space) ; 5 = PEACE Sync (/api/peace). */
export const VERSION = 5;

export default function handler(_req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.FORGE_KEY;
  const redis = !!((process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL) && (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN));
  const ok = !!key && key.length >= 1 && redis;
  res.status(200).json({
    ok,
    version: VERSION,
    codeEquipe: !key ? 'manquant (variable FORGE_KEY)' : key.length < 1 ? 'vide' : 'ok',
    base: redis ? 'ok' : 'non reliée (Storage → Upstash for Redis, puis Redeploy)',
  });
}
