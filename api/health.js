// Vérification sans code d'équipe : dit seulement si le serveur est configuré (aucune donnée, aucun secret).
export default function handler(_req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.FORGE_KEY;
  const redis = !!((process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL) && (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN));
  const ok = !!key && key.length >= 12 && redis;
  res.status(200).json({
    ok,
    codeEquipe: !key ? 'manquant (variable FORGE_KEY)' : key.length < 12 ? 'trop court (12 caractères minimum)' : 'ok',
    base: redis ? 'ok' : 'non reliée (Storage → Upstash for Redis, puis Redeploy)',
  });
}
