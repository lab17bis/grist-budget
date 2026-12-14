# Tests

- `test_calcul.js` : calculs, schéma et règles d'accès (Node, sans navigateur).
- `test_budget.py` : parcours complet de la démonstration (Playwright).
- `test_installation.py` : installation, mise à jour d'un document existant, règles d'accès et droits, sur l'API des widgets Grist simulée par `grist-mock.js`.
- `test_regles_grist.py` : règles d'accès dans un vrai serveur grist-core, avec plusieurs comptes et un visiteur sans compte (facultatif ; `actions-installation.js` fournit les actions d'installation).
- `test_public.py` : page publique, sur l'API REST de Grist simulée, avec les lignes refusées comme après installation des règles.

Lancer le serveur depuis la racine du dépôt : `python3 -m http.server 8791`, puis `PORT=8791 python3 tests/<test>.py`.
