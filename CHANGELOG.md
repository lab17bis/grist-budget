# Journal des modifications

## 2026-12-14 (première version)

- Suivi budgétaire au DSFR : enveloppes (table `Budgets`) et dépenses et recettes (table `Budget_lignes`) en trois étapes, prévu, engagé et payé.
- Liste des budgets avec totaux, filtres par exercice et par projet, recherche, jauge de consommation et alertes de dépassement.
- Fiche d'un budget : chiffres clés, répartition par catégorie, lignes à ajouter, modifier, annuler ou supprimer, ce que voit le public.
- Communication à trois niveaux (non communiqué, montant global, montant et répartition), vue Communication et page publique qui ne lit jamais les lignes.
- Rattachement aux projets et aux volets de grist-projet : leurs porteurs et responsables font partie de l'équipe du budget.
- Règles d'accès proposées dans Réglages › Données : détail réservé à l'équipe de chaque budget, y compris dans un document qui refuse tout par défaut (grist-projet) ; alerte aux propriétaires tant qu'elles ne sont pas installées ; vérification sans compte de la page publique.
- État d'une ligne payée ou encaissée en partie.
- Règles éprouvées dans un vrai Grist (test facultatif `tests/test_regles_grist.py`) : visiteur sans compte, lecteur, porteur de projet, responsable de volet.
- Réglages › Données : tables Projets et Volets de grist-projet signalées une par une.
- Installation sans casse : tables existantes gardées et complétées, colonnes manquantes signalées, formule d'équipe complétée quand grist-projet arrive ensuite.
