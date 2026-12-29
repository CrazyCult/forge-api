# Forge commune — serveur

Petit serveur pour l'onglet **Forge** de l'extension Parlamentum Brain : les lots de fer achetés à plusieurs,
le fer mis par chacun, les armes dues et ce qui a été envoyé. Une seule fonction Vercel (`api/forge.js`),
sans dépendance ; les données sont dans une base Redis gratuite (Upstash).

## Mise en route (une fois, ≈ 5 min)

1. Sur vercel.com : **Add New… → Project**, importe ce dépôt, puis **Deploy** (aucun réglage).
2. Dans le projet : **Storage → Create Database → Upstash for Redis** (offre gratuite), relie-la au projet.
   Les variables `KV_REST_API_URL` et `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_*`) sont ajoutées toutes seules.
3. **Settings → Environment Variables** : ajoute `FORGE_KEY` = un code d'équipe (n'importe quelle longueur)
   (par exemple trois mots au hasard). C'est ce code que les partenaires collent dans l'extension.
4. **Deployments → Redeploy** pour prendre en compte les variables.
5. Dans l'extension, onglet Forge : colle l'adresse du projet (`https://<projet>.vercel.app`) et le code d'équipe.

## Sécurité

- Sans le code d'équipe, le serveur ne répond rien (401). Ne publie pas le code ; change-le dans Vercel s'il fuite.
- Seuls des champs connus sont gardés (noms, quantités, statuts) ; aucun jeton du jeu n'est envoyé au serveur.

## PEACE Sync

`api/peace.js` garde le roster et les batailles affichés sur peace4hire.vercel.app (clés Redis `peace:*`, à part de la Forge).
La lecture (`GET /api/peace`) est **publique** : ce sont les données du site. Toute écriture demande le code d'équipe.
L'onglet « Peace » de Parlamentum Brain ajoute ou retire les mercenaires et envoie leurs statistiques une fois par jour.

## Tests

`npm test` (Node 18+).

## Vérifier

Ouvre l'adresse du projet : la page d'accueil dit si le code d'équipe et la base sont configurés (`/api/health`).
Utilise l'adresse **de production** (Settings → Domains, du type `forge-api-….vercel.app`), pas l'adresse
d'un déploiement (`forge-xxxxxxxx-….vercel.app`) : celles-ci sont protégées par la connexion Vercel.
