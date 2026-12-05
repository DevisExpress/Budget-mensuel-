# ORION Next — Cahier des charges
Base V7.3 : 2c24a39bac1eb28d885297a2249f1e258eec036c.
## Exigences validées
- OR-001 : conserver toutes les données et fonctionnalités existantes, anciennes sauvegardes comprises. Aucun changement d'origine web en production.
- OR-002 : PWA compatible iOS Safari, Android Chrome et ordinateur, installée ou navigateur.
- OR-003 : swipe horizontal entre onglets, défilement vertical naturel, retour système, gestes contextuels sans suppression accidentelle, navigation fixe et conservation du scroll. Respect des zones sûres et des gestes système.
- OR-004 : marque ORION seule, sans suffixe Intelligence ni robot. Fond blanc #FFFFFF et gris #F4F6F8, vert profond #064E3B, vert #167B57, vert clair #E6F3EB, ambre #B7791F, rouge #C43D45. Contrastes à valider. Alertes prioritaires en haut, montants, dates et actions explicites.
- OR-005 : transitions rapides, réduction des animations selon préférences, formulaires tactiles et accessibles, haptique uniquement si supportée.
- OR-006 : budget essentiel hors ligne, sauvegardes et restauration compatibles.
- OR-007 : bilan intelligent, trésorerie 7/30/90/365 jours, rendez-vous, anomalies, objectifs, simulateur et recommandations explicables.
- OR-008 : calculs déterministes vérifiables, séparation prévu/réel, simulations sans écriture.
- OR-009 : états maîtrisé, à anticiper, vigilance, action nécessaire ; seuils personnalisables.
- OR-010 : IA facultative, passerelle serveur authentifiée, secrets hors client et dépôt, minimisation des données, quotas, validation des réponses, aucune écriture automatique.
- OR-011 : conserver les parcours et fonctionnalités V7.3 ; une navigation principale cohérente, saisie rapide.
- OR-012 : aucune fusion, publication ou modification de main sans accord explicite et tests critiques réussis.
## Protection
Inventorier les clés bgt4, budgetV3, budgetV2, orion_plus_v6/v4/v3, orion_v21_goals, orion_backups_v1, orion_transaction_v1, orion_migrations_log et toute autre clé active. Tester avec données synthétiques uniquement, sur origine isolée. Capturer état brut et état métier avant/après ; migrations non destructives, idempotentes, sauvegarde externe vérifiée et récupération après interruption. Ne pas effacer les anciennes clés. Bloquer publication en cas de divergence inexpliquée. Tester retour arrière code ET données.
## Ordre de réalisation
P0 inventaire et tests de référence ; P1 corrections financières ; P2 interface mobile ; P3 intelligence locale ; P4 API sécurisée ; P5 validation appareils réels et pilote ; P6 publication sur accord.
## Limites
Aucun risque zéro garanti. Notifications, haptique et comportement PWA dépendent des plateformes. Aucun test déclaré réussi sans preuve. Aucun déploiement autorisé à ce stade.
