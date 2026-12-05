# Audit phase 2 — baseline V7.3
12 tests exécutés en JavaScript sur le core réel et deux fonctions extraites de js/app.js avec dépendances simulées. 9 réussis, 3 échecs. Aucun test navigateur ni appareil réel exécuté. Le script tests/regression.cjs reproduit les assertions sous Node; son exécution Node reste à vérifier.
## P0
- projectMonth appelle generateTemplates pour un mois existant, ce qui peut persister des écritures. Isoler projection pure et matérialisation explicite; vérifier état brut avant/après.
- atomicWrite utilise un journal localStorage et restaure avant en cas d'erreur; tests simples réussis. Tester panne pendant restauration, quota réel, concurrence inter-onglets, sauvegardes volumineuses et anciennes versions. Ne pas changer les clés.
## P1
- Core.totals.final ignore épargne non payée même si fromAccount=true. Exemple 2500-2000-300=200 disponible après engagement, actuellement 500. Définir champs séparés pour solde prévisionnel et disponible après épargne, sans double comptage.
- installmentItems déduit des mensualités selon temps écoulé et compte une échéance avant démarrage. Utiliser règlements confirmés, distinguer échéances prévues et impayées, traiter reports et modifications.
- birthdayNext utilise Date avec 29 février, alors que birthdayOccurrenceForYear retient 28 février : incohérence statique à reproduire.
- projectRange compare dates ISO UTC avec minuit local : risque de manquer échéance du jour selon fuseau; tester dates civiles et DST.
- savingsEngine compte les mois dépassés sans objectif dans numérateur mais pas dénominateur : risque de régularité >100%; reproduire.
## Architecture
index.html charge js/orion-core.js, js/brands.js et js/app.js (261491 caractères récupérés). Ne pas confondre avec app.js racine. Service worker cache versionné, installation complète et activation après fermeture des anciennes fenêtres; tester mise à jour et hors ligne. Le cœur comporte validation import, arrondis centimes, journal et détection de changement concurrent côté app. Pas de garantie d'intégrité complète à ce stade. Auditer XSS, performances, export/import réel, et limites PWA avant publication.
## Statut
Aucune correction applicative dans cette phase; aucune donnée réelle. Tests restants du plan initial non validés. Pas de fusion ni déploiement.
