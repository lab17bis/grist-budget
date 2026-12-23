# Journal des modifications

## Version 2, 2026-12-23

- Version 2 : une nouvelle adresse, `v2/`. La version 1 reste en service, inchangée. Pour changer, remplacez `v1` par `v2` dans l'adresse du widget ; tables et réglages sont repris tels quels.
- Rythme de dépense : la courbe de l'engagé face au temps écoulé de l'exercice.
- Importer des lignes depuis un tableur (CSV ou copier-coller) : colonnes à associer, aperçu, montants ambigus signalés au lieu d'être devinés, doublons repérés.
- Bandeau de chiffres harmonisé dans tous les widgets : même présentation, mêmes repères au téléphone et en thème sombre.

## 2026-12-23

- Les personnes qui ne sont pas propriétaires ne voient plus d'avertissement à tort (document à mettre à jour, colonnes manquantes, règles à installer) : Grist leur masque ces informations, le widget ne peut pas conclure.
- Tableau plus large que l'écran : il défile aussi au clavier dans Safari.
- Reconduire un budget sur l'exercice suivant : pièces jointes, montants et lignes prévues au choix ; le nouveau budget n'est pas communiqué.
- Fiche d'un budget : « Exporter » (tableau des lignes, impression) et mise en page imprimée propre à la fiche.
- Chaque écran a son adresse : le bouton Retour du navigateur fonctionne et une page se partage par son lien (hors de Grist ; dans Grist, l'adresse visible reste celle du document).
- Un champ obligatoire vide ou mal rempli est signalé sous le champ, et le curseur s'y place.
- Clavier et lecteurs d'écran : à chaque changement d'écran, le titre reçoit le focus ; il est repris dans le titre de l'onglet du navigateur. Seuls les messages courts sont annoncés, pas la page entière.
- Thème clair, sombre ou automatique : un seul choix dans le pied de page, commun à tous les widgets.
- Bouton « Exporter », le même dans tous les widgets : tableau (CSV), image, impression ou PDF, copie. Les fichiers sont fabriqués dans le navigateur, avec les filtres en cours.
- Pied de page : liens obligatoires (mentions légales, données personnelles, cookies) et déclaration d'accessibilité à renseigner dans « En-tête et pied » ; la déclaration suit le modèle officiel et s'affiche depuis la mention du pied de page. L'onglet Publication signale ce qui manque pour une page publique.
- Volets dépliants : présentation de l'accordéon du DSFR.
- Navigation principale du DSFR, sur une seule ligne, y compris sur téléphone.
- Éditeur : la barre et ses rubriques suivent le DSFR (navigation principale, puis onglets posés sur le panneau) ; « Enregistrer » est centré dans sa ligne ; sur un écran étroit, la navigation passe dessous et défile.
- Tableaux : toutes les colonnes sont visibles sur ordinateur, sans défilement ; l'intitulé passe à la ligne.
- Boutons d'une fiche alignés à gauche avec le texte.
- Champs d'une même rangée alignés, quelle que soit la longueur des libellés et des aides.

## 2026-12-22 (corrections issues de l'audit)
- Réglages : fermer ou recharger la page avec des réglages non enregistrés demande une confirmation. (Changer de page dans Grist retire le widget sans prévenir : aucun widget ne peut l'empêcher.)
- Accessibilité des réglages : la rubrique ouverte est annoncée comme titre et comme zone principale de la page.
- Téléphone : les sous-rubriques des réglages s'affichent sous les onglets, et non plus au-dessus ; plus de débordement en largeur.
- Pages publiques : un bandeau prévient quand le document affiché est hébergé sur un serveur qui n'est pas reconnu comme un serveur de l'administration (`commun/instances.js`). Rien n'est bloqué. Copie hébergée ailleurs : ajoutez votre serveur à la liste.
- Politique de sécurité : jsDelivr n'est plus autorisé.
- Tableaux larges : le défilement horizontal est possible au clavier.
- Publication : contrôle rapide des pages (`tests/test_fumee.py`), étiquette à chaque version stable (`outils/publier-version.sh`) et retour arrière (`outils/revenir-version.sh`).

## 2026-12-18 (détail du compteur de visites)
- `commun/configuration.js` recopié (option facultative `detail` de l'onglet Statistiques, sans effet sur cet outil).
- Compteur de visites : `commun/visites.js` recopié (nouvel appel facultatif `VisitesLab.evenement()` pour compter une action sur un élément ; colonnes `Action` et `Element` de la table `Visites`, ajoutées par le bouton *Activer le suivi détaillé* de l'onglet Statistiques ; un document sans ces colonnes continue de fonctionner tel quel). Cet outil ne compte aucun élément : rien ne change pour lui ; la case du détail se règle dans l'onglet Statistiques quand il en a un.

## 2026-12-16 (niveau de gestion)
- Choix du niveau à l'installation et dans Réglages › Dépenses : « Budget simple » (par défaut) ou « Budget de service public ». Les trois options du budget public (programme et BOP, AE et CP, plusieurs exercices) n'existent qu'à ce niveau ; revenir au niveau simple les masque sans rien perdre.
- Deux réglages d'affichage : suivre les recettes et cofinancements, montrer la répartition par catégorie.

## 2026-12-16 (options du budget public, pédagogie)
- Le réglage unique « Budget de l'État » est remplacé par trois options indépendantes : programme et BOP, AE et CP distincts, budgets sur plusieurs exercices. Aucune n'est cochée par défaut.
- Case « Budget pluriannuel » sur chaque budget : dernier exercice, exercice par ligne et échéancier n'apparaissent que si elle est cochée.
- Colonnes créées seulement pour les options cochées ; ajout par « Compléter le document » si une option est cochée plus tard. Nouvelle colonne `Pluriannuel`.
- Aide en clair : définition à côté de chaque champ, sigles expliqués au survol, encart « Comprendre ces termes » avec exemple chiffré (aussi dans les réglages).

## 2026-12-16 (budget de l'État)
- Réglage *Budget de l'État* (Réglages › Dépenses), décoché par défaut : programme et BOP sur chaque budget, filtre et recherche par BOP, synthèse par BOP.
- Autorisations d'engagement (AE) et crédits de paiement (CP) distincts : CP alloués, CP prévus (échéancier) et CP payés ; restes à engager (AE), CP disponibles et reste à payer ; alertes de dépassement des AE et des CP.
- Budgets pluriannuels : premier et dernier exercice, exercice de chaque ligne, échéancier par exercice dans la fiche.
- Nouvelles colonnes (`Programme`, `BOP`, `Exercice_fin`, `CP_alloues`, `CP_prevu`, `CP_disponible`, `Reste_a_payer` sur Budgets ; `CP_prevus`, `Exercice` sur Budget_lignes) : un document existant garde son fonctionnement, un bandeau nomme les colonnes absentes et propose de les ajouter sans rien renommer ni supprimer.
- Démonstration : programme et BOP fictifs, budget pluriannuel d'exemple.

## 2026-12-15 (Correctif éditeur de page)
- Éditeur de page (bloc-marque, boutons, pied) : un clic sur un bouton n'est plus perdu quand un champ de saisie d'image vient de perdre le focus

## 2026-12-15 (réglages en sous-onglets)
- Réglages répartis en sous-onglets pour trouver la bonne rubrique plus vite. *Général* regroupe l'essentiel et le réglage *Document de démonstration* ; les autres sous-onglets portent chacun une famille de réglages. Aucun réglage n'est retiré ni renommé : les documents existants gardent leurs valeurs.

## 2026-12-15 (bloc-marque par défaut)
- Bloc-marque « République française » affiché par défaut dès l'installation (en-tête et pied de page). Il se modifie ou se retire dans *En-tête et pied*. Un bloc-marque déjà vidé volontairement reste vide.

## 2026-12-15 (document de démonstration)
- Réglage *Document de démonstration* (Réglages › Général) : quand il est coché, les lignes ajoutées par le widget portent une identité fictive (`demonstration@exemple.fr`, « Démonstration ») au lieu de l'adresse et du nom de la personne connectée. Un bandeau le rappelle. Décoché par défaut : rien ne change dans les documents existants. Même réglage et même bandeau que grist-projet, grist-annuaire et grist-consultation.
- Toutes les écritures passent par le lot commun (`commun/demonstration.js`), qui lit dans le document les colonnes remplies à la création avec la personne connectée.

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
