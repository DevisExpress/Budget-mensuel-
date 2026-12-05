# Résultats de résistance
Exécution JavaScript isolée, stockage simulé, fonctions extraites du code réel. Aucun navigateur ni Node exécuté.
```json
{
  "before": {
    "reg": [
      [
        "centimes",
        "PASS"
      ],
      [
        "solde réel",
        "PASS"
      ],
      [
        "prévision après épargne prévue",
        "PASS"
      ],
      [
        "épargne payée",
        "PASS"
      ],
      [
        "migration ancienne",
        "PASS"
      ],
      [
        "migration idempotente",
        "PASS"
      ],
      [
        "validation date",
        "PASS"
      ],
      [
        "écriture",
        "PASS"
      ],
      [
        "récupération",
        "PASS"
      ],
      [
        "quota rollback",
        "PASS"
      ],
      [
        "projection sans écriture",
        "PASS"
      ],
      [
        "crédit avant premier paiement",
        "PASS"
      ],
      [
        "rollback multi-clés",
        "PASS"
      ],
      [
        "import malveillant rejeté",
        "PASS"
      ],
      [
        "épargne interne sans débit",
        "PASS"
      ],
      [
        "régularité bornée",
        "PASS"
      ]
    ],
    "stress": {
      "out": [
        [
          "10000 transactions",
          "PASS"
        ],
        [
          "aller-retour 10 ans",
          "PASS"
        ],
        [
          "total 1000 euros",
          "PASS"
        ],
        [
          "normalisation idempotente",
          "PASS"
        ],
        [
          "journal existant préservé",
          "FAIL",
          "assertion"
        ],
        [
          "quota journal initial",
          "PASS"
        ],
        [
          "journal corrompu",
          "PASS"
        ],
        [
          "horizon sans monthObj",
          "FAIL",
          "assertion"
        ],
        [
          "échéance 2027-02",
          "FAIL",
          "assertion"
        ],
        [
          "échéance 2028-02",
          "FAIL",
          "assertion"
        ],
        [
          "échéance 2027-04",
          "FAIL",
          "assertion"
        ],
        [
          "échéance 2027-12",
          "PASS"
        ],
        [
          "crédit impayé",
          "PASS"
        ]
      ],
      "bytes": 439048
    }
  },
  "after": {
    "reg": [
      [
        "centimes",
        "PASS"
      ],
      [
        "solde réel",
        "PASS"
      ],
      [
        "prévision après épargne prévue",
        "PASS"
      ],
      [
        "épargne payée",
        "PASS"
      ],
      [
        "migration ancienne",
        "PASS"
      ],
      [
        "migration idempotente",
        "PASS"
      ],
      [
        "validation date",
        "PASS"
      ],
      [
        "écriture",
        "PASS"
      ],
      [
        "récupération",
        "PASS"
      ],
      [
        "quota rollback",
        "PASS"
      ],
      [
        "projection sans écriture",
        "PASS"
      ],
      [
        "crédit avant premier paiement",
        "PASS"
      ],
      [
        "rollback multi-clés",
        "PASS"
      ],
      [
        "import malveillant rejeté",
        "PASS"
      ],
      [
        "épargne interne sans débit",
        "PASS"
      ],
      [
        "régularité bornée",
        "PASS"
      ]
    ],
    "stress": {
      "out": [
        [
          "10000 transactions",
          "PASS"
        ],
        [
          "aller-retour 10 ans",
          "PASS"
        ],
        [
          "total 1000 euros",
          "PASS"
        ],
        [
          "normalisation idempotente",
          "PASS"
        ],
        [
          "journal existant préservé",
          "PASS"
        ],
        [
          "quota journal initial",
          "PASS"
        ],
        [
          "journal corrompu",
          "PASS"
        ],
        [
          "horizon sans monthObj",
          "PASS"
        ],
        [
          "échéance 2027-02",
          "PASS"
        ],
        [
          "échéance 2028-02",
          "PASS"
        ],
        [
          "échéance 2027-04",
          "PASS"
        ],
        [
          "échéance 2027-12",
          "PASS"
        ],
        [
          "crédit impayé",
          "PASS"
        ]
      ],
      "bytes": 439048
    }
  }
}
```
Corrections: journal en attente non écrasé, projection horizon sans monthObj, fin de mois indexée correctement, différences de dates civiles indépendantes du changement d'heure (correction statique non testée en fuseaux réels). Restent: concurrence réelle, quota navigateur, hors ligne, reports et montants de crédit variables, anciennes sauvegardes représentatives, tests appareils. Aucun déploiement.
