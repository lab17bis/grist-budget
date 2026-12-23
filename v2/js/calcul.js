/*
 * grist-budget – calculs, schéma des tables et règles d'accès (sans interface).
 * Chargé par la page du widget (window.BudgetCalcul) et par les tests (Node : require).
 *
 * Les mêmes calculs existent deux fois, et doivent rester identiques :
 *   - ici, en JavaScript, pour l'équipe du budget, qui lit les lignes ;
 *   - dans les formules Grist (Python) des colonnes calculées de la table Budgets, seules lues par une page publique,
 *     qui ne voit jamais les lignes.
 */
(function (global) {
  'use strict';

  var NATURES = ['Dépense', 'Recette'];
  var COMMUNICATION = ['Non communiqué', 'Montant global', 'Montant et répartition'];
  var CATEGORIES = ['Prestations', 'Matériel', 'Fonctionnement', 'Déplacements', 'Communication', 'Personnel', 'Investissement', 'Autre'];
  var DEFAUTS = { categories: CATEGORIES, seuil: 90, devise: 'EUR' };
  var NOM_COLONNE_CONFIG = 'Config_budget';

  function nombre(v) { var n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : 0; }
  function arrondi(n) { return Math.round(n * 100) / 100; }
  function estRecette(l) { return l.Nature === 'Recette'; }
  function active(l) { return !l.Annule; }
  function communique(b) { return b && (b.Communication === COMMUNICATION[1] || b.Communication === COMMUNICATION[2]); }

  // Totaux d'un budget à partir de ses lignes (dépenses et recettes non annulées).
  function totaux(budget, lignes) {
    var d = (lignes || []).filter(active).filter(function (l) { return !estRecette(l); });
    var r = (lignes || []).filter(active).filter(estRecette);
    function somme(l, c) { return arrondi(l.reduce(function (s, x) { return s + nombre(x[c]); }, 0)); }
    var alloue = nombre(budget && budget.Montant_alloue);
    var t = {
      alloue: alloue, prevu: somme(d, 'Montant_prevu'), engage: somme(d, 'Montant_engage'), paye: somme(d, 'Montant_paye'),
      recettesPrevues: somme(r, 'Montant_prevu'), recettesEncaissees: somme(r, 'Montant_paye'), cpPrevus: somme(d, 'CP_prevus')
    };
    t.reste = arrondi(alloue - t.engage);
    // Autorisations d'engagement (AE) et crédits de paiement (CP) : le montant alloué est l'enveloppe d'AE ; les CP alloués,
    // quand ils ne sont pas renseignés (ou nuls), sont égaux aux AE, comme pour un budget annuel simple.
    var cp = nombre(budget && budget.CP_alloues);
    t.cpAlloues = cp > 0 ? cp : alloue;
    t.disponibleCp = arrondi(t.cpAlloues - t.paye);
    t.restePayer = arrondi(t.engage - t.paye);
    t.depasseCp = t.cpAlloues > 0 && t.paye > t.cpAlloues;
    t.depasseCpPrevus = t.cpAlloues > 0 && t.cpPrevus > t.cpAlloues;
    t.nonCouvert = t.restePayer > 0 && t.restePayer > Math.max(t.disponibleCp, 0);
    t.tauxCp = t.cpAlloues > 0 ? t.paye / t.cpAlloues : null;
    t.taux = alloue > 0 ? t.paye / alloue : null;
    t.tauxEngage = alloue > 0 ? t.engage / alloue : null;
    // Alertes : le prévu ou l'engagé dépassent l'enveloppe.
    t.depassePrevu = alloue > 0 && t.prevu > alloue;
    t.depasseEngage = alloue > 0 && t.engage > alloue;
    return t;
  }

  // Vocabulaire expliqué en clair : repris dans les aides à côté des termes et dans la page « Comprendre ».
  var AIDE = {
    programme: ['Programme', 'Regroupe les crédits d\'une même politique publique. Il se décline en un ou plusieurs BOP.'],
    bop: ['BOP (budget opérationnel de programme)', 'Partie d\'un programme confiée à un responsable pour une zone ou une mission. C\'est à ce niveau que les crédits sont répartis et suivis.'],
    ae: ['AE (autorisations d\'engagement)', 'Ce que vous avez le droit de vous engager à dépenser : une commande, un marché, une convention. L\'engagement porte sur la totalité, même si le paiement s\'étale sur plusieurs années.'],
    cp: ['CP (crédits de paiement)', 'Ce que vous pouvez effectivement payer, factures et remboursements compris. Les CP se consomment année après année.'],
    resteEngager: ['Reste à engager', 'AE allouées moins AE engagées : ce que vous pouvez encore commander ou signer.'],
    cpDisponibles: ['CP disponibles', 'CP alloués moins CP payés : ce que vous pouvez encore payer.'],
    restePayer: ['Reste à payer', 'AE engagées moins CP payés : ce qui est commandé mais pas encore réglé. Il doit être couvert par des CP, cette année ou les suivantes.'],
    pluriannuel: ['Budget pluriannuel', 'Un budget qui court sur plusieurs exercices (années budgétaires) : on engage une fois, on paie sur plusieurs années. À cocher seulement quand c\'est le cas.']
  };
  var EXEMPLE = 'Exemple : un marché de travaux de 90 000 € est signé en 2026 et payé 20 000 € en 2026, 40 000 € en 2027 et 30 000 € en 2028. ' +
    'En 2026, les AE engagées sont de 90 000 € (le marché entier), les CP payés de 20 000 €, et il reste 70 000 € à payer. ' +
    'En 2027 aucune AE n\'est engagée pour ce marché, mais 40 000 € de CP sont payés. Le reste à engager ne bouge pas : seul le reste à payer diminue.';

  // Budget sur plusieurs exercices : case « Budget pluriannuel » cochée sur le budget (le dernier exercice est facultatif).
  function pluriannuel(b) { return !!b && b.Pluriannuel === true; }
  function exercicesDe(b) {
    var d = nombre(b && b.Exercice), f = nombre(b && b.Exercice_fin);
    if (!d) return '';
    return f > d ? d + '–' + f : String(d);
  }
  // Échéancier par exercice (dépenses non annulées) : AE engagées, CP prévus et CP payés de chaque exercice.
  // Un engagement qui se paie sur plusieurs années s'écrit en une ligne par exercice : l'engagé sur l'exercice d'engagement,
  // les CP prévus et payés sur chaque exercice de paiement. Les lignes sans exercice sont regroupées à part, en dernier.
  function echeancier(lignes) {
    var r = {};
    (lignes || []).filter(active).filter(function (l) { return !estRecette(l); }).forEach(function (l) {
      var k = nombre(l.Exercice) > 0 ? String(nombre(l.Exercice)) : '';
      r[k] = r[k] || { prevu: 0, engage: 0, cpPrevus: 0, paye: 0 };
      r[k].prevu += nombre(l.Montant_prevu); r[k].engage += nombre(l.Montant_engage); r[k].cpPrevus += nombre(l.CP_prevus); r[k].paye += nombre(l.Montant_paye);
    });
    return Object.keys(r).sort(function (a, b) { return a === '' ? 1 : b === '' ? -1 : (+a) - (+b); }).map(function (k) {
      return { exercice: k ? +k : null, prevu: arrondi(r[k].prevu), engage: arrondi(r[k].engage), cpPrevus: arrondi(r[k].cpPrevus), paye: arrondi(r[k].paye) };
    });
  }
  // Synthèse par BOP des budgets donnés (avec leurs lignes) : AE et CP, restes. Les budgets sans BOP sont regroupés à part.
  function parBop(budgets, lignesDe) {
    var r = {};
    (budgets || []).forEach(function (b) {
      var k = String(b.BOP || '').trim(), t = totaux(b, lignesDe(b));
      var x = r[k] = r[k] || { bop: k, programme: '', budgets: 0, alloue: 0, engage: 0, cpAlloues: 0, paye: 0, cpPrevus: 0 };
      if (!x.programme && b.Programme) x.programme = String(b.Programme).trim();
      x.budgets++; x.alloue += t.alloue; x.engage += t.engage; x.cpAlloues += t.cpAlloues; x.paye += t.paye; x.cpPrevus += t.cpPrevus;
    });
    return Object.keys(r).sort(function (a, b) { return a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'fr'); }).map(function (k) {
      var x = r[k];
      ['alloue', 'engage', 'cpAlloues', 'paye', 'cpPrevus'].forEach(function (c) { x[c] = arrondi(x[c]); });
      x.reste = arrondi(x.alloue - x.engage); x.disponibleCp = arrondi(x.cpAlloues - x.paye); x.restePayer = arrondi(x.engage - x.paye);
      return x;
    });
  }

  // Répartition des dépenses par catégorie, dans l'ordre des catégories réglées puis des autres.
  function repartition(lignes, categories) {
    var r = {};
    (lignes || []).filter(active).filter(function (l) { return !estRecette(l); }).forEach(function (l) {
      var c = l.Categorie || 'Autre';
      r[c] = r[c] || { prevu: 0, engage: 0, paye: 0 };
      r[c].prevu += nombre(l.Montant_prevu); r[c].engage += nombre(l.Montant_engage); r[c].paye += nombre(l.Montant_paye);
    });
    var ordre = (categories || []).filter(function (c) { return r[c]; });
    Object.keys(r).forEach(function (c) { if (ordre.indexOf(c) < 0) ordre.push(c); });
    return ordre.map(function (c) { return { categorie: c, prevu: arrondi(r[c].prevu), engage: arrondi(r[c].engage), paye: arrondi(r[c].paye) }; });
  }

  // Ce qu'une page publique montre d'un budget. Avec les lignes (équipe du budget) : calculé ici ;
  // sans elles (page publique) : lu dans les colonnes Public_* calculées par Grist. Même résultat.
  function communication(budget, lignes) {
    if (!communique(budget)) return null;
    var c = { intitule: budget.Intitule || '', projet: budget.Projet_nom || '', exercice: budget.Exercice || '', message: budget.Message_public || '' };
    if (lignes) {
      var t = totaux(budget, lignes);
      c.montant = t.alloue; c.realise = t.paye;
      c.repartition = budget.Communication === COMMUNICATION[2]
        ? repartition(lignes).map(function (x) { return { categorie: x.categorie, montant: x.prevu }; }).filter(function (x) { return x.montant; }) : null;
    } else {
      c.montant = budget.Public_montant == null ? null : nombre(budget.Public_montant);
      c.realise = budget.Public_realise == null ? null : nombre(budget.Public_realise);
      var rep = null;
      try { rep = budget.Public_repartition ? JSON.parse(budget.Public_repartition) : null; } catch (e) { rep = null; }
      c.repartition = rep ? Object.keys(rep).map(function (k) { return { categorie: k, montant: nombre(rep[k]) }; }).filter(function (x) { return x.montant; }) : null;
    }
    c.taux = c.montant > 0 && c.realise != null ? c.realise / c.montant : null;
    return c;
  }

  // Adresses de courriel écrites librement (une par ligne, ou séparées par des virgules).
  function adresses(texte) {
    var m = String(texte || '').match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [];
    return m.map(function (x) { return x.toLowerCase(); }).filter(function (x, i, l) { return l.indexOf(x) === i; });
  }

  // ---------------------------------------------------------------------------
  // Formules Grist (Python)
  // ---------------------------------------------------------------------------

  function q(s) { return '"' + s + '"'; }
  var LIGNES = 'Budget_lignes.lookupRecords(Budget=$id)';
  function somme(col, recette) {
    return 'round(sum(l.' + col + ' or 0 for l in ' + LIGNES + ' if ' + (recette ? 'l.Nature == "Recette"' : 'l.Nature != "Recette"') + ' and not l.Annule), 2)';
  }
  var COMMUNIQUE = '$Communication in (' + q(COMMUNICATION[1]) + ', ' + q(COMMUNICATION[2]) + ')';

  // Équipe du budget : gestionnaires écrits dans la fiche, personne qui l'a créé, porteurs et rôle Administration
  // du projet rattaché (grist-projet), responsables du volet rattaché. Les règles d'accès s'appuient sur cette liste.
  function formuleAcces(avecProjet, avecVolet) {
    var f = 'import re\n' +
      'e = set(x.lower() for x in re.findall(r"[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+", $Gestionnaires or ""))\n' +
      'if $Cree_par:\n  e.add($Cree_par.lower())\n';
    if (avecProjet) {
      f += 'p = $Projet\nif p:\n  for c in ("Acces", "Admins"):\n    if hasattr(p, c):\n      e.update(x.lower() for x in (getattr(p, c) or []) if x)\n';
    }
    if (avecVolet) {
      f += 'v = $Volet\nif v and hasattr(v, "Contributeurs"):\n  e.update(x.lower() for x in (v.Contributeurs or []) if x)\n';
    }
    return f + 'return sorted(e)';
  }
  // Variantes de la formule d'accès posées par cet outil : reconnues pour être mises à jour quand un projet ou un volet apparaît.
  function formulesAccesConnues() {
    return [formuleAcces(false, false), formuleAcces(true, false), formuleAcces(false, true), formuleAcces(true, true)];
  }
  // Nom du projet rattaché, sauf s'il est restreint (grist-projet) : une page publique ne doit pas le révéler.
  var FORMULE_PROJET_NOM = 'p = $Projet\nif not p:\n  return ""\nif getattr(p, "Visibilite", "") == "Restreint":\n  return ""\nreturn getattr(p, "Titre", "") or ""';
  var FORMULE_REPARTITION = 'import json\nif $Communication != ' + q(COMMUNICATION[2]) + ':\n  return None\nr = {}\n' +
    'for l in ' + LIGNES + ':\n  if l.Nature == "Recette" or l.Annule:\n    continue\n  c = l.Categorie or "Autre"\n  r[c] = round(r.get(c, 0) + (l.Montant_prevu or 0), 2)\n' +
    'return json.dumps(r, ensure_ascii=False)';
  // Payé (ou encaissé) en partie : moins que l'engagé, ou que le prévu s'il n'y a pas d'engagé.
  var FORMULE_ETAT = 'r = $Nature == "Recette"\nif $Annule:\n  return "Annulé"\nif $Montant_paye:\n' +
    '  if $Montant_paye < ($Montant_engage or $Montant_prevu or 0):\n    return "Encaissé en partie" if r else "Payé en partie"\n  return "Encaissé" if r else "Payé"\n' +
    'if $Montant_engage:\n  return "Acquis" if r else "Engagé"\nreturn "Attendu" if r else "Prévu"';
  function etat(l) {
    var r = l.Nature === 'Recette', p = nombre(l.Montant_paye), e = nombre(l.Montant_engage), v = nombre(l.Montant_prevu);
    if (l.Annule) return 'Annulé';
    if (p) return p < (e || v || 0) ? (r ? 'Encaissé en partie' : 'Payé en partie') : (r ? 'Encaissé' : 'Payé');
    if (e) return r ? 'Acquis' : 'Engagé';
    return r ? 'Attendu' : 'Prévu';
  }

  function choix(l) { return { type: 'Choice', widgetOptions: JSON.stringify({ choices: l }) }; }
  var EUROS = { type: 'Numeric', widgetOptions: JSON.stringify({ numMode: 'currency', currency: 'EUR', decimals: 2 }) };
  function formule(type, f, opt) { return Object.assign({ type: type, isFormula: true, formula: f }, opt || {}); }

  // Schéma : [colonne, définition]. Les colonnes de saisie d'abord (créées avec la table), puis les colonnes calculées.
  // Projet et Volet n'existent que si le document a les tables Projets et Volets (grist-projet).
  function schema(o) {
    o = o || {};
    var cats = (o.categories && o.categories.length) ? o.categories : CATEGORIES;
    var budgets = [['Intitule', { type: 'Text', label: 'Intitulé' }]];
    if (o.projet) budgets.push(['Projet', { type: 'Ref:Projets' }]);
    if (o.volet) budgets.push(['Volet', { type: 'Ref:Volets' }]);
    var optBop = !!o.bop, optAecp = !!o.aecp, optPluri = !!o.pluri;
    budgets = budgets.concat(optBop ? [
      ['Programme', { type: 'Text', description: 'Programme budgétaire (par exemple : numéro et intitulé).' }],
      ['BOP', { type: 'Text', label: 'BOP', description: 'Budget opérationnel de programme : code et intitulé.' }]] : []);
    budgets = budgets.concat([['Exercice', { type: 'Int', description: 'Premier exercice du budget.' }]]);
    if (optPluri) budgets = budgets.concat([
      ['Pluriannuel', { type: 'Bool', label: 'Budget pluriannuel', description: 'Coché : le budget court sur plusieurs exercices (dernier exercice, exercice de chaque ligne, échéancier).' }],
      ['Exercice_fin', { type: 'Int', label: 'Dernier exercice', description: 'Dernier exercice d\'un budget pluriannuel. Facultatif.' }]]);
    budgets = budgets.concat([['Montant_alloue', Object.assign({ label: 'Montant alloué', description: 'Enveloppe disponible. Avec les AE et les CP distincts : les autorisations d\'engagement (AE).' }, EUROS)]]);
    if (optAecp) budgets.push(['CP_alloues', Object.assign({ label: 'CP alloués', description: 'Crédits de paiement alloués, tous exercices confondus. Vide ou 0 : égaux au montant alloué (AE).' }, EUROS)]);
    budgets = budgets.concat([
      ['Gestionnaires', { type: 'Text', description: 'Adresses de courriel des personnes qui gèrent ce budget, une par ligne.' }],
      ['Communication', choix(COMMUNICATION)], ['Message_public', { type: 'Text', label: 'Message public' }], ['Notes', { type: 'Text' }],
      ['Cree_par', { type: 'Text', formula: 'user.Email', label: 'Créé par' }]]);
    var lignes = [['Budget', { type: 'Ref:Budgets' }], ['Libelle', { type: 'Text', label: 'Libellé' }], ['Nature', choix(NATURES)], ['Categorie', Object.assign(choix(cats), { label: 'Catégorie' })],
      ['Montant_prevu', Object.assign({ label: 'Prévu' }, EUROS)], ['Montant_engage', Object.assign({ label: 'Engagé' }, EUROS)], ['Montant_paye', Object.assign({ label: 'Payé' }, EUROS)],
      ['Date', { type: 'Date' }], ['Tiers', { type: 'Text', description: 'Fournisseur, prestataire ou financeur.' }], ['Reference', { type: 'Text', label: 'Référence', description: 'Devis, bon de commande, convention, facture.' }],
      ['Annule', { type: 'Bool', label: 'Annulé' }], ['Notes', { type: 'Text' }], ['Cree_par', { type: 'Text', formula: 'user.Email', label: 'Créé par' }]];
    if (optAecp) lignes.push(['CP_prevus', Object.assign({ label: 'CP prévus', description: 'Paiements prévus sur cette ligne (échéancier).' }, EUROS)]);
    if (optPluri) lignes.push(['Exercice', { type: 'Int', description: 'Exercice de la ligne : d\'engagement pour les AE, de paiement pour les CP. Budget pluriannuel.' }]);
    var calculsBudgets = [];
    if (o.projet) calculsBudgets.push(['Projet_nom', formule('Text', FORMULE_PROJET_NOM, { label: 'Projet (nom public)' })]);
    calculsBudgets = calculsBudgets.concat([
      ['Prevu', formule('Numeric', somme('Montant_prevu'), Object.assign({ label: 'Prévu (calculé)' }, { widgetOptions: EUROS.widgetOptions }))],
      ['Engage', formule('Numeric', somme('Montant_engage'), { label: 'Engagé (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['Paye', formule('Numeric', somme('Montant_paye'), { label: 'Payé (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['Recettes_prevues', formule('Numeric', somme('Montant_prevu', true), { label: 'Recettes attendues (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['Recettes_encaissees', formule('Numeric', somme('Montant_paye', true), { label: 'Recettes encaissées (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['Reste', formule('Numeric', '($Montant_alloue or 0) - $Engage', { label: 'Reste à engager (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['Acces', formule('ChoiceList', formuleAcces(!!o.projet, !!o.volet), { label: 'Équipe du budget (calculé)' })],
      ['Public_montant', formule('Numeric', 'return $Montant_alloue if ' + COMMUNIQUE + ' else None', { label: 'Public : montant', widgetOptions: EUROS.widgetOptions })],
      ['Public_realise', formule('Numeric', 'return $Paye if ' + COMMUNIQUE + ' else None', { label: 'Public : réalisé', widgetOptions: EUROS.widgetOptions })],
      ['Public_repartition', formule('Text', FORMULE_REPARTITION, { label: 'Public : répartition' })]]);
    if (optAecp) calculsBudgets = calculsBudgets.concat([
      ['CP_prevu', formule('Numeric', somme('CP_prevus'), { label: 'CP prévus (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['CP_disponible', formule('Numeric', '($CP_alloues or $Montant_alloue or 0) - $Paye', { label: 'CP disponibles (calculé)', widgetOptions: EUROS.widgetOptions })],
      ['Reste_a_payer', formule('Numeric', '$Engage - $Paye', { label: 'Reste à payer (calculé)', widgetOptions: EUROS.widgetOptions })]]);
    var calculsLignes = [['Etat', formule('Text', FORMULE_ETAT, { label: 'État (calculé)' })],
      ['Acces', formule('ChoiceList', 'list($Budget.Acces) if $Budget else []', { label: 'Équipe du budget (calculé)' })]];
    // Identifiant détaché du libellé : renommer une colonne dans Grist ne casse pas le widget.
    [budgets, lignes, calculsBudgets, calculsLignes].forEach(function (l) { l.forEach(function (c) { if (c[1].label) c[1].untieColIdFromLabel = true; }); });
    return { Budgets: budgets, Budget_lignes: lignes, calculs: { Budgets: calculsBudgets, Budget_lignes: calculsLignes } };
  }

  // ---------------------------------------------------------------------------
  // Règles d'accès proposées (format de commun/donnees.js)
  // ---------------------------------------------------------------------------

  // Colonnes de Budgets lisibles par tous ceux qui lisent la ligne (dont une page publique si le budget est communiqué).
  var COLONNES_PUBLIQUES = ['Intitule', 'Projet', 'Volet', 'Projet_nom', 'Exercice', 'Communication', 'Message_public', 'Public_montant', 'Public_realise', 'Public_repartition', NOM_COLONNE_CONFIG];
  function colonnesSensibles(colonnesBudgets) {
    return (colonnesBudgets || []).filter(function (c) { return COLONNES_PUBLIQUES.indexOf(c) < 0 && c !== 'id' && c !== 'manualSort' && !/^gristHelper_/.test(c); });
  }
  var MEMOS = {
    lignes: 'Le détail d\'un budget n\'est visible que par son équipe',
    ecrireLigne: 'On n\'écrit que dans un budget dont on fait partie de l\'équipe',
    montants: 'Les montants détaillés sont réservés à l\'équipe du budget',
    cache: 'Ce budget n\'est pas communiqué',
    modifier: 'Seule l\'équipe d\'un budget le modifie',
    garder: 'La personne qui enregistre un budget doit faire partie de son équipe',
    lire: 'Lecture permise après les refus précédents',
    ecrire: 'Écriture de l\'équipe permise après les refus précédents'
  };
  function regles(colonnesBudgets) {
    var NP = 'user.Access != OWNER';
    function membre(x) { return '(user.Email and user.Email.lower() in ' + x + '.Acces)'; }
    var sensibles = colonnesSensibles(colonnesBudgets);
    var r = [
      { table: 'Budget_lignes', cols: '*', formule: NP + ' and not ' + membre('rec'), droits: '-RUD', memo: MEMOS.lignes,
        effet: 'le détail des dépenses et des recettes n\'est lu, modifié ou retiré que par l\'équipe du budget (gestionnaires, personne qui l\'a créé, porteurs et rôle Administration du projet rattaché, responsables du volet) et par les propriétaires du document ; jamais par une page publique' },
      { table: 'Budget_lignes', cols: '*', formule: NP + ' and not ' + membre('newRec'), droits: '-CU', memo: MEMOS.ecrireLigne,
        effet: 'personne n\'ajoute une ligne à un budget dont il ne fait pas partie de l\'équipe' }];
    if (sensibles.length) {
      r.push({ table: 'Budgets', cols: sensibles.join(','), formule: NP + ' and not ' + membre('rec'), droits: '-R', memo: MEMOS.montants,
        effet: 'hors de l\'équipe, les montants, l\'équipe, les notes et l\'auteur d\'un budget sont masqués (colonnes ' + sensibles.join(', ') + ')' });
    }
    r.push({ table: 'Budgets', cols: '*', formule: NP + ' and not ' + membre('rec') + ' and rec.Communication not in ("' + COMMUNICATION[1] + '", "' + COMMUNICATION[2] + '")', droits: '-R', memo: MEMOS.cache,
      effet: 'hors de l\'équipe, un budget n\'apparaît que s\'il est communiqué, et seulement par ses colonnes publiques' });
    r.push({ table: 'Budgets', cols: '*', formule: NP + ' and not ' + membre('rec'), droits: '-UD', memo: MEMOS.modifier,
      effet: 'seule l\'équipe d\'un budget le modifie ou le retire' });
    r.push({ table: 'Budgets', cols: '*', formule: NP + ' and not ' + membre('newRec'), droits: '-CU', memo: MEMOS.garder,
      effet: 'la personne qui crée ou modifie un budget en fait toujours partie (elle y est inscrite d\'office à la création)' });
    // Autorisations explicites, après les refus : elles ne profitent qu'à l'équipe (et, en lecture, aux budgets communiqués).
    // Indispensables quand le document refuse tout par défaut (règle « Par défaut : rien » de grist-projet), sans effet sinon.
    r.push({ table: 'Budgets', cols: '*', formule: 'True', droits: '+R', memo: MEMOS.lire,
      effet: 'après les refus ci-dessus, chacun lit ce qui lui reste permis : son budget en entier, les autres budgets communiqués par leurs colonnes publiques, même si le document refuse tout par défaut' });
    r.push({ table: 'Budgets', cols: '*', formule: 'user.Access in [EDITOR, OWNER]', droits: '+CUD', memo: MEMOS.ecrire,
      effet: 'les éditeurs de l\'équipe gèrent leurs budgets, même si le document refuse tout par défaut' });
    r.push({ table: 'Budget_lignes', cols: '*', formule: 'True', droits: '+R', memo: MEMOS.lire,
      effet: 'l\'équipe du budget lit ses lignes, même si le document refuse tout par défaut' });
    r.push({ table: 'Budget_lignes', cols: '*', formule: 'user.Access in [EDITOR, OWNER]', droits: '+CUD', memo: MEMOS.ecrire,
      effet: 'les éditeurs de l\'équipe gèrent les lignes de leurs budgets, même si le document refuse tout par défaut' });
    return r;
  }

  // Rythme de la dépense sur un exercice : engagé cumulé mois par mois, et ce que donnerait la même allure jusqu'au 31 décembre.
  // C'est un repère (prolongement d'une moyenne), pas une prévision comptable. maintenant : secondes UTC.
  function rythme(budget, lignes, maintenant) {
    var an = parseInt(budget.Exercice, 10), alloue = nombre(budget.Montant_alloue);
    if (!an || !(alloue > 0) || pluriannuel(budget)) return null;
    var debut = Date.UTC(an, 0, 1) / 1000, fin = Date.UTC(an + 1, 0, 1) / 1000;
    if (maintenant < debut) return null;
    var arret = Math.min(maintenant, fin - 1), clos = maintenant >= fin, sansDate = 0, total = 0, l = [];
    lignes.forEach(function (x) {
      var m = nombre(x.Montant_engage);
      if (x.Annule || x.Nature === 'Recette' || !m) return;
      total += m;
      if (!x.Date) { sansDate += m; return; }
      // Un engagement daté avant l'exercice compte dès janvier ; un engagement déjà saisi mais daté plus tard compte aujourd'hui.
      l.push([Math.min(arret, Math.max(debut, x.Date)), m]);
    });
    if (l.length < 2) return null;
    var points = [], cumul = sansDate, dernier = new Date(arret * 1000).getUTCMonth();
    for (var mo = 0; mo <= dernier; mo++) {
      var a = Date.UTC(an, mo, 1) / 1000, b = Math.min(Date.UTC(an, mo + 1, 1) / 1000 - 1, arret);
      l.forEach(function (x) { if (x[0] >= a && x[0] <= Date.UTC(an, mo + 1, 1) / 1000 - 1) cumul += x[1]; });
      points.push({ mois: mo, part: (b + 1 - debut) / (fin - debut), engage: arrondi(cumul) });
    }
    var part = (arret - debut) / (fin - debut), projete = null;
    // Trop tôt dans l'année, une seule commande fausserait tout : pas de projection avant deux mois.
    if (!clos && part >= 2 / 12 && total > 0) projete = arrondi(total / part);
    var r = { exercice: an, alloue: alloue, engage: arrondi(total), sansDate: arrondi(sansDate), points: points, part: part, clos: clos, projete: projete };
    var final = clos ? r.engage : projete;
    r.ecart = final === null ? null : arrondi(alloue - final);
    r.avis = final === null ? '' : r.ecart < -0.02 * alloue ? 'depasse' : r.ecart > 0.05 * alloue ? 'reste' : 'juste';
    return r;
  }

  var api = {
    NATURES: NATURES, COMMUNICATION: COMMUNICATION, CATEGORIES: CATEGORIES, DEFAUTS: DEFAUTS, NOM_COLONNE_CONFIG: NOM_COLONNE_CONFIG,
    COLONNES_PUBLIQUES: COLONNES_PUBLIQUES, MEMOS: MEMOS,
    nombre: nombre, etat: etat, totaux: totaux, rythme: rythme, pluriannuel: pluriannuel, AIDE: AIDE, EXEMPLE: EXEMPLE, exercicesDe: exercicesDe, echeancier: echeancier, parBop: parBop, repartition: repartition, communication: communication, communique: communique, adresses: adresses,
    schema: schema, formuleAcces: formuleAcces, formulesAccesConnues: formulesAccesConnues, colonnesSensibles: colonnesSensibles, regles: regles
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BudgetCalcul = api;
})(typeof window !== 'undefined' ? window : globalThis);
