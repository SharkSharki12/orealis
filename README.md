# Le Monde d'Orealis

Monde RP géopolitique multijoueur (Electron + Firebase), à partir du 1er janvier 1880.

- **Carte** 40 000 × 20 000 px (carte de 1880 + continents complétés en blanc), frontières, terrains, fuseaux horaires, villes.
- **Multijoueur** temps réel via Firebase (Realtime Database + Authentication).
- **Temps** : 1 h en jeu = 1 h réelle ; ×5 pendant les sessions RP lancées par un admin.
- **Frise chronologique**, **guerres** et **batailles en temps réel** (style War of Dots).
- **Mises à jour automatiques** depuis les Releases de ce dépôt.

## Publier une nouvelle version
1. Augmenter `version` dans `package.json` (ex. 2.0.1).
2. Envoyer sur la branche `main`.
3. GitHub Actions construit l'installeur Windows et publie la release `v2.0.1` ; les apps installées se mettent à jour toutes seules.

## Développement
```
npm install
npm start
```
Règles de sécurité Firebase : `database.rules.json` (à coller dans la console Firebase › Realtime Database › Règles).
