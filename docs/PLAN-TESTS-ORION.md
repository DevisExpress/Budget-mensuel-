# Plan de non-régression ORION
Statut : préparé, aucun test exécuté. Données exclusivement synthétiques, environnement isolé de la production. Pour chaque cas conserver fixture, résultat attendu, résultat observé et preuve. Toute divergence critique bloque la publication.
| ID | Scénario | Critère attendu |
|---|---|---|
| D01 | Import V2 | Toutes données métier conservées |
| D02 | Import V3 | Idem |
| D03 | Import V6 | Idem |
| D04 | Export/import V7.3 | Égalité métier et identifiants |
| D05 | Migration répétée | Idempotence |
| D06 | JSON corrompu | Refus sans écriture |
| D07 | Quota stockage | Échec explicite, état précédent récupérable |
| D08 | Interruption écriture | Récupération cohérente |
| D09 | Deux fenêtres | Aucun écrasement silencieux |
| D10 | Retour arrière | Ancienne version lit les données compatibles |
| F01 | Achat 600 en 6 fois, 1 paiement confirmé | Dette réelle 500 |
| F02 | Projection mois existant | Aucune mutation stockage |
| F03 | Revenus 2500, charges 2000, épargne prévue 300 | Disponible après épargne 200 |
| F04 | Récurrence 100 sur 3 mois restants | Prévision 300, annualisation distincte |
| F05 | Anniversaire 29 février | Règle uniforme année non bissextile |
| F06 | Projection patrimoine | Scénarios explicites, frais et inflation distincts |
| F07 | Alerte hors premier plan | Limites affichées, aucun engagement non vérifié |
| F08 | Mois incomplet | Comparaison signalée ou normalisée |
| F09 | Récurrences répétées | Aucun doublon |
| M01 | Safari iOS et PWA | Navigation, saisie, restauration |
| M02 | Chrome Android et PWA | Même critères |
| M03 | Swipe et gestes système | Pas de conflit ni suppression |
| M04 | Hors ligne et mise à jour cache | Budget utilisable, données intactes |
| M05 | Dix années de données | Mesurer latence et mémoire, fixer seuils après référence |
| S01 | API indisponible | Budget local fonctionnel |
| S02 | Secret API | Aucun secret dans client, dépôt ou logs |
| S03 | Réponse IA invalide | Rejet, aucune mutation |
| S04 | Quota et authentification | Accès non autorisé refusé |
## Exécution future
Créer fixtures synthétiques par version, tests unitaires des fonctions pures, tests navigateur avec capture localStorage avant/après, puis validation sur appareils réels. Aucun workflow de déploiement ajouté. Vérifier également l'intégrité de main et la compatibilité des sauvegardes avant toute fusion.
