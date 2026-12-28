# Custom Valley – application atelier

Application de gestion statique (interface V19), publiée par GitHub Pages.

## Démarrage et validation locale

- Servir les fichiers depuis un serveur HTTP local pour utiliser les API navigateur en contexte local.
- `node tests/night-regression.cjs` : régressions fonctionnelles sur fixtures synthétiques, sans réseau ni données réelles.
- `node --experimental-websocket tests/mobile-smoke.cjs` : recette isolée Chrome à 320, 390 et 430 px. Requiert Google Chrome et Node avec WebSocket ; `CHROME_BIN` permet de choisir le binaire. Le test démarre un serveur loopback et un profil navigateur neuf, bloque les connexions externes, et supprime ses données temporaires.
- Ne pas tester avec le compte réel, un espace synchronisé, un vrai client, ni envoyer de notification ou d'encaissement.

## Structure

- `index.html` : interface, formulaires, navigation, stockage local, synchronisation et orchestration.
- `crm-v19.js` : clients, prospects, boîte de réception, rendez-vous, liens de suivi.
- `cv-intake.js` / `cv-intake.css` : réception privée, états des lieux, signatures, impression et export PDF.
- `cv-night-*.js` : recherche, atelier, navigation, planning, devis, stocks, réapprovisionnement, règlements, consommations, sécurité et sauvegardes.
- `sw.js` et `manifest.webmanifest` : application installable et notifications.
- `.github/workflows/cv-night-regression.yml` : contrôles automatiques à chaque évolution concernée.

## Publication sûre

1. Partir de la dernière révision `main`, vérifier les fonctions existantes et préserver les identifiants, schémas et données.
2. Tester les modifications sur une branche de validation `night-mobile-validation`, avec fixtures exclusivement synthétiques ; attendre le succès des deux suites.
3. Publier sur `main` uniquement si la branche est fondée sur sa révision actuelle et les tests passent. Mettre à jour la révision affichée et les versions de cache des modules réellement changés. Vérifier la fin du déploiement Pages et les fichiers servis.
4. Ne jamais modifier les fiches signées, les historiques financiers et les données de clients pour tester. Ne jamais ajouter de clé privée, secret serveur ou donnée métier au dépôt.

## Sauvegarde

La branche `backup-2026-12-27-avant-refonte` conserve la version du code antérieure à la refonte du 28 décembre 2026 : elle ne doit pas être modifiée. Une sauvegarde de code ne restaure pas les données métier. Pour celles-ci, utiliser les fonctions de sauvegarde chiffrée et de vérification avant restauration dans l’espace propriétaire ; ne pas écraser un espace synchronisé.

Les vérifications automatisées réduisent le risque de régression. Elles ne remplacent pas un essai sur appareil physique et une validation des usages réels.
