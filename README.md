# grist-budget

> **Widget-outil pour Grist, clé en main.** Il ajoute à un document Grist un suivi budgétaire au Système de design de l'État (DSFR) : des enveloppes budgétaires, leurs dépenses et recettes (prévues, engagées, payées), des alertes de dépassement, et une vue de communication qui montre ce qui est financé sans jamais exposer le détail.

Le détail d'un budget est réservé à son équipe ; le public ne voit que ce que l'équipe choisit de communiquer. Rattaché à [grist-projet](https://github.com/lab17bis/grist-projet), un budget suit un projet ou l'un de ses volets, ses porteurs font partie de l'équipe du budget, et la synthèse du projet affiche ses budgets en lecture seule.

Tout se règle dans Grist, sans toucher au code. Le dépôt ne contient que le code : aucune donnée réelle.

Démonstration avec des données fictives (rien n'est enregistré) : <https://lab17bis.github.io/grist-budget/v1/>

## À quoi ça sert

| Vue | Ce qu'elle montre | Qui la voit |
| --- | --- | --- |
| **Budgets** | La liste des enveloppes (filtres par exercice et par projet, recherche), les totaux alloués, engagés, payés et restant à engager, la consommation de chaque enveloppe et ses alertes | Chaque personne voit le détail des budgets dont elle fait partie de l'équipe, et seulement les informations publiques des autres |
| **Fiche d'un budget** | Les chiffres clés, la jauge de consommation, la répartition des dépenses par catégorie, les dépenses et recettes avec leur état, ce que voit le public, les notes de l'équipe | L'équipe du budget |
| **Communication** | Les budgets communiqués : montant mobilisé, part réalisée, répartition prévue par catégorie si le budget le permet, message public | Tout le monde, y compris une page publique sans compte Grist |

Chaque ligne avance en trois étapes : **prévu** (devis, estimation), **engagé** (commande, convention signée), **payé** (facture réglée). Une recette ou un cofinancement suit les mêmes étapes (attendu, acquis, encaissé) et reste à part des dépenses. Une ligne annulée est gardée pour mémoire mais ne compte plus.

Alertes : prévu au-delà de l'enveloppe, engagé au-delà de l'enveloppe, enveloppe engagée au-delà d'un seuil réglable (90 % par défaut). Elles portent toujours un texte, jamais une couleur seule.

## Niveau de gestion : simple ou service public

Le niveau se choisit à l'installation, puis dans *Réglages › Dépenses*, et se change à tout moment sans rien supprimer.

- **Budget simple** (par défaut) : une enveloppe avec ses lignes prévues, engagées et payées, en vocabulaire courant.
- **Budget de service public** : donne accès à trois options, décrites ci-dessous. Revenir au niveau simple masque ces options sans effacer ni les données ni les cases cochées.

Deux réglages d'affichage valent pour les deux niveaux : *Suivre les recettes et cofinancements* et *Montrer la répartition par catégorie* (tous deux cochés par défaut).

### Les trois options du service public

Dans *Réglages › Dépenses*, au niveau service public, trois options se cochent séparément, selon le contexte. Si une option demande des colonnes absentes du document, le widget le signale et propose de les ajouter, sans rien renommer ni supprimer.

| Option | Ce qu'elle ajoute |
| --- | --- |
| **Programme et BOP** | Un programme et un BOP (budget opérationnel de programme) sur chaque budget, un filtre et une recherche par BOP, et une synthèse par BOP |
| **AE et CP distincts** | Le montant alloué devient les AE allouées (autorisations d'engagement) ; les CP alloués (crédits de paiement) s'ajoutent, vides ou à 0 ils sont égaux aux AE. Sur chaque ligne : AE prévues, AE engagées, CP prévus et CP payés. Calcul du reste à engager (AE), des CP disponibles et du reste à payer, avec alertes de dépassement |
| **Budgets sur plusieurs exercices** | Une case « Budget pluriannuel » sur chaque budget. Cochée : dernier exercice (facultatif), exercice de chaque ligne et échéancier par exercice. Décochée : rien de cela n'apparaît |

Les options se combinent librement : un projet interne peut n'utiliser que les exercices multiples, une direction financière tout cocher. Un engagement qui se paie sur plusieurs années s'écrit en une ligne par exercice (l'engagé sur l'exercice d'engagement, les CP prévus et payés sur chaque exercice de paiement).

**Aide en clair.** Les sigles (AE, CP, BOP) portent leur explication au survol, les champs de saisie une courte définition, et un encart « Comprendre ces termes » donne tout le vocabulaire avec un exemple chiffré. La même page figure dans les réglages.

La communication publique ne change pas : le montant communiqué est l'enveloppe (les AE), la part réalisée est le payé. Les colonnes ajoutées sont masquées hors de l'équipe par les règles d'accès proposées, comme les autres montants.

## Trois niveaux de communication

Chaque budget choisit ce qu'il montre hors de son équipe :

| Niveau | Hors de l'équipe et en page publique |
| --- | --- |
| Non communiqué (par défaut) | Rien : le budget n'apparaît pas |
| Montant global | L'intitulé, le projet (sauf projet restreint), l'exercice, le montant alloué, la part payée, le message public |
| Montant et répartition | La même chose, plus la répartition prévue des dépenses par catégorie |

Les lignes, les tiers, les références, les notes et l'équipe ne sont **jamais** communiqués.

## Le brancher

1. **Ouvrir le document Grist** : un document vide, ou celui qui contient déjà les tables de grist-projet (`Projets`, `Volets`) pour rattacher les budgets aux projets.
2. **Ajouter le widget** : *Ajouter › Ajouter une page › Personnalisé*, sur n'importe quelle table. Choisissez *URL personnalisée*, saisissez `https://lab17bis.github.io/grist-budget/v1/` et donnez l'**accès complet au document**.
3. **Installer** : *Créer les tables* (`Budgets`, `Budget_lignes`), ou *avec un exemple fictif* pour essayer. Les tables existantes ne sont pas modifiées. À faire par un propriétaire du document.
4. **Protéger le détail** : *Réglages › Données › Installer les règles proposées*. Tant que les règles ne sont pas installées, toute personne qui a accès au document lit le détail de tous les budgets ; le widget l'annonce à ses propriétaires.

## L'équipe d'un budget

Elle est calculée par Grist dans la colonne `Acces` de chaque budget. Elle réunit :

- les adresses écrites dans **Gestionnaires** (une par ligne) ;
- la personne qui a **créé** le budget (inscrite d'office) ;
- si le budget est rattaché à un projet de grist-projet : ses **porteurs** et les personnes du **rôle Administration** ;
- si le budget est rattaché à un volet : les **responsables du volet**.

## Les règles d'accès proposées

*Réglages › Données* liste les règles et les installe en un clic, sur les tables qui n'en ont pas encore (les règles posées par ailleurs ne sont jamais modifiées). Hors des propriétaires du document :

| Règle | Effet |
| --- | --- |
| Le détail d'un budget n'est visible que par son équipe | Les lignes ne sont lues, modifiées ou retirées que par l'équipe du budget ; jamais par une page publique |
| On n'écrit que dans un budget dont on fait partie de l'équipe | Personne n'ajoute une ligne à un autre budget |
| Les montants détaillés sont réservés à l'équipe du budget | Hors de l'équipe, les montants, l'équipe, les notes et l'auteur sont masqués |
| Ce budget n'est pas communiqué | Hors de l'équipe, un budget n'apparaît que s'il est communiqué, par ses seules colonnes publiques |
| Seule l'équipe d'un budget le modifie | Modification et suppression réservées à l'équipe |
| La personne qui enregistre un budget doit faire partie de son équipe | Personne ne crée un budget pour une autre équipe |
| Lecture, puis écriture de l'équipe, permises après les refus précédents | Autorisations explicites, posées après tous les refus : elles rendent le budget utilisable dans un document qui refuse tout par défaut (règle « Par défaut : rien » de grist-projet), sans rien ouvrir de plus |

Les propriétaires du document gardent tous les droits : réservez ce rôle aux personnes qui administrent le document. Après installation, vérifiez avec *Voir en tant que* dans *Permissions avancées*, ou avec le widget [grist-acces](https://github.com/lab17bis/grist-acces).

**Formulaires Grist.** Un formulaire Grist publié écrit dans sa table sans tenir compte des règles d'accès : n'en publiez pas sur `Budgets` ni sur `Budget_lignes`.

## Le régler

La barre de l'éditeur est commune à tous les widgets : nom du widget et statut d'enregistrement à gauche, onglets *Réglages*, *En-tête et pied*, *Aperçu*, *Publication* et *Statistiques* au centre, bouton *Enregistrer* à droite. L'outil s'utilise dans l'onglet *Aperçu*, ouvert par défaut.

| Rubrique | Ce qu'on y règle |
| --- | --- |
| Réglages › Général | Les catégories de dépenses (une par ligne ; une catégorie retirée reste sur les lignes qui l'utilisent) et le seuil d'alerte de consommation |
| Réglages › Données | Les tables de l'outil, les outils qui les partagent, les règles d'accès proposées et leur installation |
| En-tête et pied | Comme pour les autres outils de la famille |
| Publication | L'affichage de cette vue Grist (éditeur ou page d'usage) et la page publique |

Les réglages sont enregistrés en JSON dans la **description de la colonne `Config_budget`** de la table `Budgets`.

**Document de démonstration.** Dans *Réglages › Général*, la case *Ce document sert de démonstration* sert aux documents montrés à d'autres : les lignes que vous ajoutez portent une identité fictive (`demonstration@exemple.fr`, « Démonstration ») au lieu de votre adresse et de votre nom, dans toutes les colonnes que Grist remplit avec la personne connectée. Un bandeau le rappelle. Décochée par défaut. Ne la cochez pas pour un usage réel. Fichier partagé `commun/demonstration.js`.

## Page publique

L'onglet *Publication* construit le lien d'une page publique, sans compte Grist, qui montre seulement la vue *Communication*. Il faut :

1. installer les règles d'accès (*Réglages › Données*) ;
2. partager le document en lecture publique (*Partager › Lien public*) ;
3. coller le lien du document dans l'onglet *Publication*.

Le widget **vérifie sans compte** ce que lit un visiteur et alerte si le détail des lignes, les montants détaillés ou des budgets non communiqués sont lisibles. La page publique ne lit que la table `Budgets` et ses colonnes publiques, calculées par Grist (`Public_montant`, `Public_realise`, `Public_repartition`) : elle ne demande jamais les lignes.

## Modèle de données

**Budgets**

| Colonne | Type | Rôle |
| --- | --- | --- |
| `Intitule` | Texte | Nom de l'enveloppe |
| `Projet` | Référence `Projets` | Seulement si le document a une table `Projets` (grist-projet) |
| `Volet` | Référence `Volets` | Seulement si le document a une table `Volets` (grist-projet) |
| `Exercice` | Entier | Année budgétaire (premier exercice d'un budget pluriannuel) |
| `Pluriannuel` | Booléen | Budget sur plusieurs exercices (option *Budgets sur plusieurs exercices*) |
| `Exercice_fin` | Entier | Dernier exercice d'un budget pluriannuel, facultatif (même option) |
| `Programme`, `BOP` | Texte | Programme et budget opérationnel de programme (option *Programme et BOP*) |
| `Montant_alloue` | Numérique (€) | Enveloppe disponible ; les autorisations d'engagement (AE) avec l'option *AE et CP distincts* |
| `CP_alloues` | Numérique (€) | Option AE et CP : crédits de paiement alloués, tous exercices confondus ; vide ou 0 : égaux au montant alloué |
| `Gestionnaires` | Texte | Adresses de courriel de l'équipe, une par ligne |
| `Communication` | Choix | Non communiqué, Montant global, Montant et répartition |
| `Message_public` | Texte | Phrase affichée avec le budget communiqué |
| `Notes` | Texte | Notes de l'équipe, jamais communiquées |
| `Cree_par` | Texte | Adresse de la personne qui a créé le budget (inscrite par Grist) |
| `Projet_nom` | Formule | Titre du projet, vide si le projet est restreint |
| `Prevu`, `Engage`, `Paye` | Formules | Totaux des dépenses non annulées |
| `Recettes_prevues`, `Recettes_encaissees` | Formules | Totaux des recettes non annulées |
| `Reste` | Formule | Montant alloué moins engagé (reste à engager) |
| `CP_prevu` | Formule | Total des CP prévus des dépenses non annulées |
| `CP_disponible` | Formule | CP alloués (ou montant alloué) moins payé |
| `Reste_a_payer` | Formule | Engagé moins payé |
| `Acces` | Formule (liste) | Équipe du budget, utilisée par les règles d'accès |
| `Public_montant`, `Public_realise`, `Public_repartition` | Formules | Ce que montre la communication ; vides si le budget n'est pas communiqué |
| `Config_budget` | Texte | Réglages du widget (dans la description de la colonne) |

**Budget_lignes**

| Colonne | Type | Rôle |
| --- | --- | --- |
| `Budget` | Référence `Budgets` | Budget de la ligne |
| `Libelle` | Texte | Objet de la dépense ou de la recette |
| `Nature` | Choix | Dépense ou Recette |
| `Categorie` | Choix | Catégories réglées |
| `Montant_prevu`, `Montant_engage`, `Montant_paye` | Numérique (€) | Les trois étapes (AE prévues, AE engagées et CP payés avec l'option *AE et CP distincts*) |
| `CP_prevus` | Numérique (€) | Option AE et CP : paiements prévus sur la ligne (échéancier) |
| `Exercice` | Entier | Option plusieurs exercices : exercice de la ligne (d'engagement pour les AE, de paiement pour les CP) |
| `Date`, `Tiers`, `Reference` | Date, texte | Date, fournisseur ou financeur, pièce (devis, bon de commande, facture) |
| `Annule` | Booléen | Ligne gardée pour mémoire, hors des totaux |
| `Notes`, `Cree_par` | Texte | Notes, auteur |
| `Etat` | Formule | Prévu, Engagé, Payé (ou Attendu, Acquis, Encaissé pour une recette), Annulé |
| `Acces` | Formule (liste) | Équipe du budget de la ligne |

Les identifiants de colonnes sont détachés de leurs libellés : renommer une colonne dans Grist ne casse pas le widget.

## Documents existants et mises à jour

Le widget s'adapte au document au lieu de le casser :

- une table `Budgets` ou `Budget_lignes` déjà présente est gardée, avec ses données ; le widget lui ajoute seulement les colonnes qui lui manquent ;
- s'il manque des colonnes (version précédente, table créée à la main), un bandeau les nomme et propose *Compléter le document* ; rien n'est renommé ni supprimé ;
- si grist-projet est installé après le budget, le widget propose d'ajouter les colonnes `Projet` et `Volet` et de compléter la formule d'équipe ; une formule retouchée à la main est gardée.

## Espaces clés en main

- [espace-pilotage](https://github.com/lab17bis/espace-pilotage) : piloter une équipe (management visuel, réunions, projets, budgets, indicateurs). La page *Budgets* y est installée, avec ses règles d'accès.

## Rythme de dépense et import de lignes

- **Rythme** : sur la fiche d'un budget, la courbe cumulée de l'engagé et la part de l'exercice écoulée. Elle aide à voir une sous-consommation avant la fin de l'année. Elle se masque dans les réglages.
- **Importer des lignes** : collez un tableau ou choisissez un fichier CSV. Vous associez les colonnes, vérifiez l'aperçu, puis validez. Un montant qui peut se lire de deux façons (« 1.500 ») est signalé, pas deviné. Le fichier est lu dans le navigateur, il n'est envoyé nulle part.

## Le développer

- `js/calcul.js` : calculs, schéma des tables et règles d'accès, sans interface (testés avec Node).
- `js/app.js` : l'interface et les échanges avec Grist.
- `commun/` : le lot commun aux widgets de la famille (barre, éditeur, rubrique Données, page publique, statistiques), copié à l'identique dans chaque dépôt.
- `exemples/demo.json` : données fictives de la démonstration et de l'exemple installable.

Tests :

```sh
node tests/test_calcul.js
python3 -m http.server 8791 &   # depuis la racine du dépôt
PORT=8791 python3 tests/test_budget.py        # parcours de la démonstration
PORT=8791 python3 tests/test_installation.py  # installation, mise à jour, règles (API Grist simulée)
PORT=8791 python3 tests/test_public.py        # page publique (API REST simulée)
GRIST_URL=http://localhost:8484 python3 tests/test_regles_grist.py  # règles d'accès dans un vrai Grist (facultatif)
```

`test_regles_grist.py` éprouve les règles dans un serveur grist-core qui fait confiance à un en-tête d'identité (`GRIST_FORWARD_AUTH_HEADER=X-User`, `GRIST_IGNORE_SESSION=true`) : visiteur sans compte, lecteur, porteur d'un projet, responsable d'un volet, écritures permises et refusées. Sans serveur joignable, il s'arrête sans échec.

La version servie par GitHub Pages est figée dans `v1/` (`sh outils/figer-version.sh 1`) quand les tests passent.

## Version stable et version d'essai

L'adresse `…/v1/` est la version stable : c'est la seule à utiliser dans un document en service. L'adresse sans numéro suit la version en cours et sert à essayer les nouveautés.

### Annoncer une nouvelle version

Le fichier `versions.json`, à la racine du dépôt, permet d'annoncer une future version (`v2/`) aux documents en service. Tant que `proposer` vaut `false`, rien ne s'affiche. Une fois à `true`, les propriétaires d'un document voient un bandeau dans l'éditeur du widget : ils lisent les nouveautés, puis changent de version d'un clic, pour ce widget ou pour tous ceux du document. Seule l'adresse du widget change dans les vues ; les données, les tables, les réglages et les règles d'accès restent en place, et le retour en arrière est possible. Le format du fichier est décrit au début de `commun/migration.js`.

Pour publier une nouvelle version stable : essayez d'abord à l'adresse sans numéro, puis lancez `sh outils/publier-version.sh 1` (ou `2` pour une version qui change les tables). Le script contrôle les pages, copie la version, pose une étiquette et publie. En cas de problème, `sh outils/revenir-version.sh <étiquette>` (ou `<commit> 1`) remet la version stable dans un état antérieur.

## Licence

MIT. Conçu par le Lab 17 bis, le laboratoire d'innovation publique de l'académie de Reims.
