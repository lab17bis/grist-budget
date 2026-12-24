/*
 * grist-budget – suivi budgétaire d'un projet ou d'une action, widget-outil Grist au DSFR.
 *
 * Tables créées par l'outil :
 *   - Budgets : une enveloppe (intitulé, exercice, montant alloué, équipe, niveau de communication), rattachée
 *     s'ils existent à un projet (table Projets) et à un volet (table Volets) de grist-projet ;
 *   - Budget_lignes : les dépenses et recettes d'un budget, avec trois étapes (prévu, engagé, payé).
 * Trois vues : la liste des budgets, la fiche d'un budget (pour son équipe) et la communication (ce que voit le public :
 * montant, réalisé, répartition par catégorie si le budget le permet, jamais le détail des lignes).
 * Les règles d'accès proposées (Réglages › Données) réservent le détail à l'équipe du budget.
 * Réglage « Budget de l'État » (Réglages › Dépenses) : programme et BOP, autorisations d'engagement (AE) et crédits de paiement (CP),
 * restes (à engager en AE, disponible en CP, à payer), budgets sur plusieurs exercices avec échéancier par exercice.
 *
 * Hors de Grist (page ouverte directement), il charge des données fictives.
 */
(function () {
  'use strict';
  // Écritures dans Grist : passent par le lot commun, qui remplace l'identité de la personne connectée dans un document de démonstration.
  function appliquerDoc(a) { return window.DemoLab ? window.DemoLab.appliquer(a) : grist.docApi.applyUserActions(a); }

  var K = window.BudgetCalcul;
  var NOM_COLONNE_CONFIG = K.NOM_COLONNE_CONFIG;
  var PUBLIC = !!(window.GristPublic && window.GristPublic.actif);
  var DEMO = window.self === window.top && !PUBLIC;
  var C = {};
  var reglages = {};
  var meta = { tables: [], colonnes: [], colConfig: false, memosACL: null };
  var data = { Budgets: [], Budget_lignes: [], Projets: [], Volets: [] };
  var etat = { vue: 'liste', budget: null, filtres: { exercice: '', projet: '', bop: '', recherche: '' }, edition: null, ligne: null, confirmer: null, alerte: null, aclLisible: false, filtreLignes: '' };
  var app = document.getElementById('bg-app');

  // ---------------------------------------------------------------------------
  // Outils
  // ---------------------------------------------------------------------------

  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function enLignes(cols) { var ids = cols.id || [], k = Object.keys(cols); return ids.map(function (_, i) { var o = {}; k.forEach(function (c) { o[c] = cols[c][i]; }); return o; }); }
  function liste(v) { return Array.isArray(v) ? (v[0] === 'L' ? v.slice(1) : v) : []; }
  function censure(v) { return Array.isArray(v) && v[0] === 'C'; }
  function badge(t, c) { return t ? '<span class="fr-badge fr-badge--sm fr-badge--no-icon' + (c ? ' fr-badge--' + c : '') + '">' + esc(t) + '</span>' : ''; }
  function anneeCourante() { return new Date().getFullYear(); }
  function aujourdhui() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000; }
  function dateTexte(sec) { return sec ? new Date(sec * 1000).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : ''; }
  function dateSaisie(sec) { return sec ? new Date(sec * 1000).toISOString().slice(0, 10) : ''; }
  function saisieVersDate(t) { var p = String(t || '').split('-'); return p.length === 3 ? Date.UTC(+p[0], +p[1] - 1, +p[2]) / 1000 : null; }
  // « 1 200,50 », « 1200.5 » ou « 1 200 € » : nombre, ou null si vide.
  function montantSaisi(t) {
    var s = String(t == null ? '' : t).replace(/[\s  €]/g, '').replace(',', '.');
    if (!s) return null;
    var n = parseFloat(s);
    return isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  function euros(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var entier = Math.round(n) === n;
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: C.devise || 'EUR', minimumFractionDigits: entier ? 0 : 2, maximumFractionDigits: 2 }).format(n);
  }
  function pct(x) { return x === null || x === undefined || !isFinite(x) ? '—' : Math.round(x * 100) + ' %'; }

  function aTable(t) { return meta.tables.some(function (x) { return x.tableId === t; }); }
  function colonnesDe(t) {
    var tb = meta.tables.filter(function (x) { return x.tableId === t; })[0];
    return tb ? meta.colonnes.filter(function (c) { return c.parentId === tb.id; }) : [];
  }
  function colonne(t, c) { return colonnesDe(t).filter(function (x) { return x.colId === c; })[0] || null; }
  function aColonne(t, c) { return !!colonne(t, c); }
  // Budget de l'État : champs, colonnes et vocabulaire propres (programme, BOP, AE, CP, exercices). Un champ n'est proposé que si sa colonne existe.
  function optBop() { return C.bop === true; }
  function optAecp() { return C.aecp === true; }
  function optPluri() { return C.pluri === true; }
  function champBudget(col) {
    var o = col === 'Programme' || col === 'BOP' ? optBop() : col === 'CP_alloues' ? optAecp() : optPluri();
    return o && (DEMO || aColonne('Budgets', col));
  }
  function champLigne(col) { return (col === 'CP_prevus' ? optAecp() : optPluri()) && (DEMO || aColonne('Budget_lignes', col)); }
  // Exercice de chaque ligne : seulement pour un budget coché « pluriannuel ».
  function lignePluri(b) { return !!b && K.pluriannuel(b) && champLigne('Exercice'); }
  // Aide en clair d'un terme : sigle avec son explication au survol, et définition complète dans la page « Comprendre ».
  function terme(cle, texte) { var a = K.AIDE[cle]; return '<abbr title="' + esc(a[0] + ' : ' + a[1]) + '">' + esc(texte) + '</abbr>'; }
  function comprendre(ouvert) {
    var cles = [];
    if (optBop()) cles.push('programme', 'bop');
    if (optAecp()) cles.push('ae', 'cp', 'resteEngager', 'cpDisponibles', 'restePayer');
    if (optPluri()) cles.push('pluriannuel');
    if (!cles.length) return '';
    return '<details class="bg-comprendre"' + (ouvert ? ' open' : '') + '><summary>Comprendre ces termes</summary><dl>' +
      cles.map(function (k) { return '<dt>' + esc(K.AIDE[k][0]) + '</dt><dd>' + esc(K.AIDE[k][1]) + '</dd>'; }).join('') + '</dl>' +
      (optAecp() ? '<p class="fr-text--sm">' + esc(K.EXEMPLE) + '</p>' : '') + '</details>';
  }
  function avecProjet() { return DEMO || aTable('Projets'); }
  function avecVolet() { return DEMO || aTable('Volets'); }

  // ---------------------------------------------------------------------------
  // Réglages
  // ---------------------------------------------------------------------------

  function appliquerReglages(r) {
    reglages = r || {};
    if (window.DemoLab) window.DemoLab.regler(!DEMO && !PUBLIC && reglages.demonstration === true);
    C = Object.assign({}, K.DEFAUTS, reglages);
    if (!Array.isArray(C.categories) || !C.categories.length) C.categories = K.DEFAUTS.categories.slice();
    C.seuil = num(C.seuil) || K.DEFAUTS.seuil;
    // Niveau de gestion : « public » donne accès aux options du budget public (cochées une à une) ; sinon le suivi reste celui d'une enveloppe simple.
    C.niveau = reglages.niveau === 'public' ? 'public' : 'simple';
    C.bop = C.niveau === 'public' && reglages.bop === true; C.aecp = C.niveau === 'public' && reglages.aecp === true; C.pluri = C.niveau === 'public' && reglages.pluri === true;
    C.recettes = reglages.recettes !== false; C.repartition = reglages.repartition !== false; C.rythme = reglages.rythme !== false;
    var page = Object.assign({ marque: 'République\nfrançaise', titre: 'Budgets', pied: { accessibilite: '' } }, reglages.page || {});
    if (window.PageDSFR) {
      var cible = window.PageDSFR.appliquer(page, { entete: document.getElementById('entete'), pied: document.getElementById('pied'), accueil: '#' });
      cible.entete.id = 'entete'; cible.pied.id = 'pied';
    }
  }

  // ---------------------------------------------------------------------------
  // Chargement
  // ---------------------------------------------------------------------------

  function relatives(o) {
    var auj = aujourdhui();
    Object.keys(o).forEach(function (k) {
      if (typeof o[k] === 'string' && /^J[+-]\d+$/.test(o[k])) o[k] = auj + 86400 * (+o[k].slice(1));
      else if (o[k] === 'A0') o[k] = anneeCourante();
      else if (typeof o[k] === 'string' && /^A[+-]\d+$/.test(o[k])) o[k] = anneeCourante() + (+o[k].slice(1));
    });
    return o;
  }
  function chargerDemo() {
    return fetch('exemples/demo.json').then(function (r) { return r.json(); }).then(function (j) {
      meta.tables = []; meta.colonnes = [];
      Object.keys(j.tables).forEach(function (t, i) {
        meta.tables.push({ id: i + 1, tableId: t });
        data[t] = j.tables[t].map(function (l) { return relatives(Object.assign({}, l)); });
      });
      // Démonstration : la personne fait partie de l'équipe de tous les budgets ; noms de projets calculés comme dans Grist.
      data.Budgets.forEach(function (b) {
        b.Acces = ['L', 'vous@exemple.fr'];
        var p = projet(b.Projet); b.Projet_nom = p && p.Visibilite !== 'Restreint' ? p.Titre : '';
      });
      meta.colConfig = true;
      appliquerReglages(Object.assign({ page: { titre: 'Budgets', sousTitre: 'Démonstration' } }, j.reglages || {}));
    });
  }

  function chargerGrist() {
    return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column'),
      PUBLIC ? Promise.resolve({ id: [] }) : grist.docApi.fetchTable('_grist_ACLResources').catch(function () { return { id: [] }; }),
      PUBLIC ? Promise.resolve(null) : grist.docApi.fetchTable('_grist_ACLRules').catch(function () { return null; })]).then(function (m) {
      meta.tables = enLignes(m[0]).filter(function (t) { return !/^_grist/.test(t.tableId); });
      meta.colonnes = enLignes(m[1]);
      // Grist ne transmet les règles d'accès qu'aux personnes qui ont tous les droits (propriétaires).
      etat.aclLisible = (m[2].id || []).length > 0;
      meta.memosACL = m[3] && (m[3].id || []).length ? enLignes(m[3]).map(function (r) { return r.memo || ''; }) : null;
      var c = colonne('Budgets', NOM_COLONNE_CONFIG);
      meta.colConfig = !!c;
      var r = {};
      try { r = c && c.description ? JSON.parse(c.description) : {}; } catch (e) { r = {}; }
      appliquerReglages(r);
      // Page publique : seule la table Budgets est lue (ses colonnes publiques). Jamais les lignes.
      var tables = PUBLIC ? ['Budgets'] : ['Budgets', 'Budget_lignes', 'Projets', 'Volets'];
      return Promise.all(tables.map(function (t) {
        if (!aTable(t)) { data[t] = []; return null; }
        return grist.docApi.fetchTable(t).then(function (x) { data[t] = enLignes(x); }).catch(function () { data[t] = []; });
      }));
    });
  }
  function charger() { return DEMO ? chargerDemo() : chargerGrist(); }

  // ---------------------------------------------------------------------------
  // Données
  // ---------------------------------------------------------------------------

  function projet(id) { return (data.Projets || []).filter(function (p) { return p.id === num(id); })[0] || null; }
  function volet(id) { return (data.Volets || []).filter(function (v) { return v.id === num(id); })[0] || null; }
  function budget(id) { return (data.Budgets || []).filter(function (b) { return b.id === num(id); })[0] || null; }
  function lignesDu(b) { return (data.Budget_lignes || []).filter(function (l) { return num(l.Budget) === b.id; }); }
  function nomProjet(b) { var p = projet(b.Projet); return p ? (p.Titre || 'Projet sans titre') : (b.Projet_nom || ''); }
  function nomVolet(b) { var v = volet(b.Volet); return v ? (v.Nom || '') : ''; }
  // Membre de l'équipe du budget : sa liste d'équipe est lisible. Quand les règles sont posées, elle n'arrive en clair
  // qu'aux membres et aux propriétaires ; sans règles, tout le monde lit tout et Grist reste seul juge des écritures.
  function membre(b) { return DEMO || (!PUBLIC && !!b && !censure(b.Acces) && !censure(b.Montant_alloue)); }
  function reglesPosees() {
    if (DEMO) return true;
    if (!meta.memosACL) return null; // inconnu (personne qui n'est pas propriétaire)
    return meta.memosACL.indexOf(K.MEMOS.lignes) >= 0;
  }
  function exercices() {
    var l = (data.Budgets || []).map(function (b) { return b.Exercice; }).filter(Boolean);
    return l.filter(function (x, i) { return l.indexOf(x) === i; }).sort(function (a, b) { return b - a; });
  }
  function bops() {
    var l = (data.Budgets || []).map(function (b) { return String(b.BOP || '').trim(); }).filter(Boolean);
    return l.filter(function (x, i) { return l.indexOf(x) === i; }).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
  }
  function budgetsFiltres() {
    var f = etat.filtres, q = f.recherche.trim().toLowerCase();
    return (data.Budgets || []).filter(function (b) {
      if (f.exercice && String(b.Exercice) !== String(f.exercice)) return false;
      if (f.projet && String(num(b.Projet)) !== String(f.projet)) return false;
      if (f.bop && String(b.BOP || '').trim() !== f.bop) return false;
      if (q && (String(b.Intitule || '') + ' ' + nomProjet(b) + ' ' + nomVolet(b) + ' ' + String(b.BOP || '') + ' ' + String(b.Programme || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return (num(b.Exercice) - num(a.Exercice)) || String(a.Intitule || '').localeCompare(String(b.Intitule || ''), 'fr'); });
  }

  // ---------------------------------------------------------------------------
  // Écritures
  // ---------------------------------------------------------------------------

  function ecrireDemo(actions) {
    var ids = [];
    actions.forEach(function (a) {
      var t = a[1]; data[t] = data[t] || [];
      if (a[0] === 'AddRecord') {
        var id = data[t].reduce(function (m, l) { return Math.max(m, l.id); }, 0) + 1;
        var l = Object.assign({ id: id }, a[3]);
        if (t === 'Budgets') { l.Acces = ['L', 'vous@exemple.fr']; var p = projet(l.Projet); l.Projet_nom = p ? p.Titre : ''; }
        data[t].push(l); ids.push(id);
      } else if (a[0] === 'BulkAddRecord') {
        a[2].forEach(function (_, i) { var n = {}; Object.keys(a[3]).forEach(function (c) { n[c] = a[3][c][i]; }); n.id = data[t].reduce(function (m, l) { return Math.max(m, l.id); }, 0) + 1; data[t].push(n); ids.push(n.id); });
      } else if (a[0] === 'UpdateRecord') {
        var x = data[t].filter(function (l) { return l.id === a[2]; })[0];
        if (x) Object.assign(x, a[3]);
        if (x && t === 'Budgets') { var pp = projet(x.Projet); x.Projet_nom = pp ? pp.Titre : ''; }
        ids.push(null);
      } else if (a[0] === 'RemoveRecord') {
        data[t] = data[t].filter(function (l) { return l.id !== a[2]; }); ids.push(null);
      } else if (a[0] === 'BulkRemoveRecord') {
        data[t] = data[t].filter(function (l) { return a[2].indexOf(l.id) < 0; }); ids.push(null);
      }
    });
    return Promise.resolve({ retValues: ids });
  }
  function ecrire(actions) { return DEMO ? ecrireDemo(actions) : appliquerDoc(actions); }
  function messageRefus(err) {
    var memos = ((err && err.details && err.details.memos) || []).map(function (m) { return typeof m === 'string' ? m : (m && m.text) || ''; })
      .filter(function (m, i, l) { return m && l.indexOf(m) === i; });
    var msg = String((err && err.message) || err);
    if (memos.length) return 'Enregistrement refusé : ' + memos.join(' ');
    if (/access rules/i.test(msg)) return 'Enregistrement refusé par les règles d\'accès du document : vous ne faites pas partie de l\'équipe de ce budget.';
    return 'Enregistrement refusé par Grist. Vérifiez vos droits sur le document. (' + msg + ')';
  }
  function executer(actions, message, apres) {
    return ecrire(actions).then(function (res) {
      etat.alerte = message ? { type: 'success', texte: message } : null;
      if (apres) apres(res);
      return DEMO ? null : charger();
    }).then(rendre).catch(function (err) {
      etat.alerte = { type: 'error', texte: messageRefus(err) };
      rendre();
    });
  }

  // ---------------------------------------------------------------------------
  // Rendu
  // ---------------------------------------------------------------------------

  // Bandeau du document de démonstration, puis l'alerte en cours.
  function blocAlerte() { return (window.DemoLab ? window.DemoLab.bandeau() : '') + blocAlerteSeule(); }
  function blocAlerteSeule() {
    return etat.alerte ? '<div class="fr-alert fr-alert--sm fr-alert--' + etat.alerte.type + ' bg-alerte" role="' + (etat.alerte.type === 'error' ? 'alert' : 'status') + '"><p>' + esc(etat.alerte.texte) + '</p></div>' : '';
  }
  // Propriétaire du document, règles non posées : tout le budget est lisible par toute personne qui a accès au document.
  function blocReglesManquantes() {
    if (DEMO || PUBLIC || reglesPosees() !== false) return '';
    return '<div class="fr-alert fr-alert--warning fr-mb-3w"><h2 class="fr-alert__title">Le détail des budgets n\'est pas encore protégé</h2>' +
      '<p>Toute personne qui a accès à ce document lit les montants et les lignes de tous les budgets, et un document partagé publiquement les montre à tout le monde. ' +
      'Installez les règles d\'accès proposées : le détail sera réservé à l\'équipe de chaque budget, et seuls les budgets communiqués resteront visibles des autres, sans leurs lignes.</p>' +
      '<button type="button" class="fr-btn fr-btn--sm" data-action="ouvrir-donnees">Installer les règles (Réglages › Données)</button></div>';
  }
  function chiffre(n, lib, mod) { return { n: n, lib: lib, etat: mod || '' }; }
  function chiffres(l) { return window.NavLab.chiffres(l); }
  // Jauge : part engagée et part payée de l'enveloppe. Les valeurs sont toujours écrites en texte à côté.
  function jauge(t) {
    if (!(t.alloue > 0)) return '<p class="bg-gris fr-text--sm">Aucun montant alloué.</p>';
    var e = Math.min(100, Math.round(100 * t.engage / t.alloue)), p = Math.min(100, Math.round(100 * t.paye / (optAecp() ? (t.cpAlloues || t.alloue) : t.alloue)));
    return '<div class="bg-jauge" aria-hidden="true"><span class="bg-jauge__engage" style="width:' + e + '%"></span><span class="bg-jauge__paye" style="width:' + p + '%"></span></div>' +
      '<p class="fr-text--xs bg-gris bg-jauge__texte">' + (optAecp() ? 'Engagé ' + pct(t.tauxEngage) + ' des AE · payé ' + pct(t.tauxCp) + ' des CP' : 'Payé ' + pct(t.taux) + ' · engagé ' + pct(t.tauxEngage) + ' de l\'enveloppe') + '</p>';
  }
  function alertesBudget(t, b) {
    var a = [];
    if (t.depasseEngage) a.push(badge(optAecp() ? 'AE engagées au-delà des AE allouées' : 'Engagé au-delà de l\'enveloppe', 'error'));
    else if (t.depassePrevu) a.push(badge(optAecp() ? 'AE prévues au-delà des AE allouées' : 'Prévu au-delà de l\'enveloppe', 'warning'));
    else if (t.tauxEngage !== null && t.tauxEngage * 100 >= C.seuil) a.push(badge((optAecp() ? 'AE engagées à ' : 'Enveloppe engagée à ') + pct(t.tauxEngage), 'warning'));
    if (optAecp()) {
      if (t.depasseCp) a.push(badge('CP payés au-delà des CP alloués', 'error'));
      else if (t.depasseCpPrevus) a.push(badge('CP prévus au-delà des CP alloués', 'warning'));
      if (t.nonCouvert) a.push(badge(K.pluriannuel(b) ? 'Reste à payer sur les exercices suivants' : 'Reste à payer non couvert par les CP', K.pluriannuel(b) ? 'info' : 'warning'));
    }
    return a.join(' ');
  }
  function badgeCommunication(b) {
    if (b.Communication === K.COMMUNICATION[2]) return badge('Communiqué avec répartition', 'blue-ecume');
    if (b.Communication === K.COMMUNICATION[1]) return badge('Montant communiqué', 'blue-ecume');
    return badge('Non communiqué', '');
  }

  function navigation() {
    if (PUBLIC) return '';
    var o = [['liste', 'Budgets'], ['communication', 'Communication']];
    return window.NavLab.nav(o.map(function (x) {
      return { libelle: x[1], attributs: 'data-vue="' + x[0] + '"', actif: etat.vue === x[0] || (x[0] === 'liste' && etat.vue === 'fiche') };
    }), { libelle: 'Navigation des budgets', classe: 'bg-nav' });
  }

  function rendre() {
    monterCoque();
    if (!DEMO && !PUBLIC && (!aTable('Budgets') || !aTable('Budget_lignes'))) { app.innerHTML = vueInstallation(); return; }
    var h = navigation() + blocAlerte();
    if (!PUBLIC) h += blocReglesManquantes() + blocColonnesManquantes();
    if (PUBLIC || etat.vue === 'communication') h += vueCommunication();
    else if (etat.vue === 'fiche' && budget(etat.budget)) h += vueFiche(budget(etat.budget));
    else { etat.vue = 'liste'; h += vueListe(); }
    app.innerHTML = h;
    // Fiche imprimée : l'en-tête et l'information, sans les commandes (voir css/app.css).
    document.body.classList.toggle('bg-imprime-fiche', etat.vue === 'fiche' && !PUBLIC);
    var f = app.querySelector('[data-focus]');
    if (f) f.focus();
    if (adresse) adresse.noter();
  }

  // Une adresse par écran : #/budget/3, #/communication ; la liste n'en a pas. Le bouton Retour du navigateur y revient.
  var adresse = PUBLIC ? null : window.ErgoLab.adresses({
    lire: function () { return etat.vue === 'fiche' ? '/budget/' + etat.budget : etat.vue === 'communication' ? '/communication' : ''; },
    ouvrir: function (a) { allerA(a); rendre(); }
  });
  function allerA(a) {
    var m = /^\/budget\/(\d+)$/.exec(a);
    etat.vue = m ? 'fiche' : a === '/communication' ? 'communication' : 'liste'; etat.budget = m ? +m[1] : null;
    etat.edition = null; etat.ligne = null; etat.confirmer = null; etat.alerte = null; etat.imp = null;
  }
  if (adresse) allerA(adresse.initiale);

  // --- Liste des budgets -------------------------------------------------------

  // Montants d'une ligne de la liste : budgets de l'équipe (calculés sur les lignes) ou informations publiques.
  // Export du tableau affiché : mêmes filtres, et pour un budget dont on n'est pas de l'équipe, seulement ce qu'il communique.
  window.ExportLab.definir('budgets', {
    imprimer: function () { window.print(); },
    csv: function () {
      var L = optAecp(), Bp = optBop(), P = optPluri();
      return window.ExportLab.csv('budgets', [['Budget'].concat(Bp ? ['Programme', 'BOP'] : [], ['Projet', 'Volet', P ? 'Exercices' : 'Exercice', L ? 'AE allouées (€)' : 'Alloué (€)', L ? 'AE engagées (€)' : 'Engagé (€)'], L ? ['CP alloués (€)', 'CP payés (€)'] : ['Payé (€)'])].concat(budgetsFiltres().map(function (b) {
        var tete = [b.Intitule || 'Budget sans intitulé'].concat(Bp ? [b.Programme || '', b.BOP || ''] : [], [nomProjet(b) || '', nomVolet(b) || '', P ? K.exercicesDe(b) : (b.Exercice || '')]);
        if (!membre(b)) { var c = K.communication(b, null); return tete.concat([c ? num(c.montant) : '', ''], L ? [''] : [], [c ? num(c.realise) : '']); }
        var t = K.totaux(b, lignesDu(b));
        return tete.concat([t.alloue, t.engage], L ? [t.cpAlloues] : [], [t.paye]);
      })));
    }
  });

  function tableauBudgets(bs) {
    var L = optAecp(), Bp = optBop(), P = optPluri();
    var h = '<div class="fr-table fr-table--no-caption bg-table"><div class="fr-table__wrapper"><div class="fr-table__container" tabindex="0" role="group" aria-label="Tableau, défilement horizontal possible"><div class="fr-table__content"><table><caption>Budgets</caption><thead><tr>' +
      '<th scope="col">Budget</th><th scope="col">' + (P ? 'Exercices' : 'Exercice') + '</th><th scope="col" class="bg-num">' + (L ? 'AE allouées' : 'Alloué') + '</th><th scope="col" class="bg-num">' + (L ? 'AE engagées' : 'Engagé') + '</th>' +
      (L ? '<th scope="col" class="bg-num">CP alloués</th><th scope="col" class="bg-num">CP payés</th>' : '<th scope="col" class="bg-num">Payé</th>') + '<th scope="col">Consommation</th></tr></thead><tbody>';
    bs.forEach(function (b) {
      var rattache = [Bp ? (b.BOP || b.Programme || '') : '', nomProjet(b), nomVolet(b)].filter(Boolean).join(' › ');
      var exo = P ? K.exercicesDe(b) : (b.Exercice || '');
      var nom = '<button type="button" class="bg-lien" data-fiche="' + b.id + '">' + esc(b.Intitule || 'Budget sans intitulé') + '</button>' + (rattache ? '<br><span class="fr-text--xs bg-gris">' + esc(rattache) + '</span>' : '');
      if (!membre(b)) {
        var c = K.communication(b, null);
        h += '<tr><td>' + nom + '<br>' + badge('Informations publiques', '') + '</td><td>' + esc(exo) + '</td><td class="bg-num">' + (c ? euros(c.montant) : '—') + '</td><td class="bg-num">—</td>' +
          (L ? '<td class="bg-num">—</td>' : '') + '<td class="bg-num">' + (c ? euros(c.realise) : '—') + '</td><td>' + (c ? pct(c.taux) + ' réalisé' : '') + '</td></tr>';
        return;
      }
      var t = K.totaux(b, lignesDu(b));
      h += '<tr><td>' + nom + '<br>' + badgeCommunication(b) + ' ' + alertesBudget(t, b) + '</td><td>' + esc(exo) + (P && K.pluriannuel(b) ? '<br>' + badge('Pluriannuel', 'blue-ecume') : '') + '</td><td class="bg-num">' + euros(t.alloue) + '</td><td class="bg-num">' + euros(t.engage) + '</td>' +
        (L ? '<td class="bg-num">' + euros(t.cpAlloues) + '</td>' : '') + '<td class="bg-num">' + euros(t.paye) + '</td><td class="bg-cellule-jauge">' + jauge(t) + '</td></tr>';
    });
    return h + '</tbody></table></div></div></div></div>';
  }
  // Synthèse par BOP des budgets dont la personne fait partie de l'équipe : AE, CP et restes.
  function syntheseBop(lisibles) {
    var g = K.parBop(lisibles, lignesDu), A = optAecp();
    if (!g.some(function (x) { return x.bop; })) return '';
    var th = function (t, num) { return '<th scope="col"' + (num ? ' class="bg-num"' : '') + '>' + t + '</th>'; };
    var td = function (v, rouge) { return '<td class="bg-num' + (rouge ? ' bg-rouge' : '') + '">' + euros(v) + '</td>'; };
    return '<section class="bg-bloc"><h2 class="fr-h5">Synthèse par BOP</h2><div class="fr-table fr-table--sm fr-table--no-caption bg-table"><div class="fr-table__wrapper"><div class="fr-table__container" tabindex="0" role="group" aria-label="Tableau, défilement horizontal possible"><div class="fr-table__content"><table><caption>Synthèse par BOP</caption><thead><tr>' +
      th(terme('bop', 'BOP')) + th('Budgets', true) + (A ?
        th(terme('ae', 'AE') + ' allouées', true) + th(terme('ae', 'AE') + ' engagées', true) + th(terme('resteEngager', 'Reste à engager'), true) + th(terme('cp', 'CP') + ' alloués', true) + th(terme('cp', 'CP') + ' payés', true) + th(terme('cpDisponibles', 'CP disponibles'), true) + th(terme('restePayer', 'Reste à payer'), true) :
        th('Alloué', true) + th('Engagé', true) + th('Payé', true) + th('Reste à engager', true)) + '</tr></thead><tbody>' +
      g.map(function (x) {
        return '<tr><td>' + (x.bop ? esc(x.bop) : '<span class="bg-gris">Sans BOP</span>') + (x.programme ? '<br><span class="fr-text--xs bg-gris">' + esc(x.programme) + '</span>' : '') + '</td><td class="bg-num">' + x.budgets + '</td>' +
          (A ? td(x.alloue) + td(x.engage) + td(x.reste, x.reste < 0) + td(x.cpAlloues) + td(x.paye) + td(x.disponibleCp, x.disponibleCp < 0) + td(x.restePayer) :
            td(x.alloue) + td(x.engage) + td(x.paye) + td(x.reste, x.reste < 0)) + '</tr>';
      }).join('') + '</tbody></table></div></div></div></div></section>';
  }

  function vueListe() {
    var bs = budgetsFiltres(), lisibles = bs.filter(membre), L = optAecp(), Bp = optBop();
    var tot = lisibles.reduce(function (s, b) { var t = K.totaux(b, lignesDu(b)); s.alloue += t.alloue; s.engage += t.engage; s.paye += t.paye; s.cpAlloues += t.cpAlloues; return s; }, { alloue: 0, engage: 0, paye: 0, cpAlloues: 0 });
    var ex = exercices(), projets = (data.Projets || []).filter(function (p) { return (data.Budgets || []).some(function (b) { return num(b.Projet) === p.id; }); }), lb = Bp ? bops() : [];
    var h = '<div class="bg-titre-ligne"><h1 class="fr-h3">Budgets</h1><div class="lab-gestes">' + (bs.length ? window.ExportLab.bouton('budgets', { csv: true, imprimer: true }) : '') +
      '<button type="button" class="fr-btn fr-icon-add-line fr-btn--icon-left gp-ecriture" data-action="nouveau-budget">Nouveau budget</button></div></div>';
    if (etat.edition === 'nouveau') h += formulaireBudget(null);
    h += '<div class="bg-filtres">' +
      '<div class="fr-input-group"><label class="fr-label" for="bg-recherche">Rechercher</label><input class="fr-input" id="bg-recherche" data-filtre="recherche" value="' + esc(etat.filtres.recherche) + '" placeholder="' + (Bp ? 'Intitulé, BOP, programme, projet, volet' : 'Intitulé, projet, volet') + '"></div>' +
      '<div class="fr-select-group"><label class="fr-label" for="bg-f-ex">Exercice</label><select class="fr-select" id="bg-f-ex" data-filtre="exercice"><option value="">Tous</option>' +
        ex.map(function (x) { return '<option value="' + esc(x) + '"' + (String(x) === String(etat.filtres.exercice) ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div>' +
      (lb.length ? '<div class="fr-select-group"><label class="fr-label" for="bg-f-bop">BOP</label><select class="fr-select" id="bg-f-bop" data-filtre="bop"><option value="">Tous</option>' +
        lb.map(function (x) { return '<option value="' + esc(x) + '"' + (x === etat.filtres.bop ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div>' : '') +
      (projets.length ? '<div class="fr-select-group"><label class="fr-label" for="bg-f-pr">Projet</label><select class="fr-select" id="bg-f-pr" data-filtre="projet"><option value="">Tous</option>' +
        projets.map(function (p) { return '<option value="' + p.id + '"' + (String(p.id) === String(etat.filtres.projet) ? ' selected' : '') + '>' + esc(p.Titre || 'Projet sans titre') + '</option>'; }).join('') + '</select></div>' : '') +
      '</div>';
    if (lisibles.length) {
      var reste = Math.round((tot.alloue - tot.engage) * 100) / 100, dispo = Math.round((tot.cpAlloues - tot.paye) * 100) / 100;
      h += L ? chiffres([chiffre(euros(tot.alloue), 'AE allouées'), chiffre(euros(tot.engage), 'AE engagées'), chiffre(euros(reste), 'restent à engager (AE)', reste < 0 ? 'rouge' : ''), chiffre(euros(tot.cpAlloues), 'CP alloués'), chiffre(euros(tot.paye), 'CP payés'), chiffre(euros(dispo), 'CP disponibles', dispo < 0 ? 'rouge' : '')])
        : chiffres([chiffre(euros(tot.alloue), 'alloués'), chiffre(euros(tot.engage), 'engagés'), chiffre(euros(tot.paye), 'payés'), chiffre(euros(reste), 'restent à engager', tot.engage > tot.alloue ? 'rouge' : '')]);
      if (lisibles.length < bs.length) h += '<p class="fr-text--xs bg-gris">Totaux des ' + lisibles.length + ' budgets dont vous faites partie de l\'équipe. Les autres ne montrent que ce qu\'ils communiquent.</p>';
      if (Bp) h += syntheseBop(lisibles);
      h += comprendre(false);
    }
    if (!bs.length) {
      h += '<p class="bg-vide">' + ((data.Budgets || []).length ? 'Aucun budget ne correspond aux filtres.' : 'Aucun budget pour l\'instant. Créez le premier avec « Nouveau budget ».') + '</p>';
      return h;
    }
    return h + tableauBudgets(bs);
  }

  // --- Formulaire d'un budget -----------------------------------------------------

  function optionsVolets(idProjet, choisi) {
    return '<option value="">Aucun</option>' + (data.Volets || []).filter(function (v) { return num(v.Projet) === num(idProjet); }).map(function (v) {
      return '<option value="' + v.id + '"' + (num(choisi) === v.id ? ' selected' : '') + '>' + esc(v.Nom || 'Volet sans nom') + '</option>';
    }).join('');
  }
  function formulaireBudget(b) {
    var id = b ? b.id : 'n', v = b || { Exercice: anneeCourante(), Communication: K.COMMUNICATION[0] };
    var h = '<form class="bg-formulaire" data-form="budget" data-id="' + (b ? b.id : '') + '"><h2 class="fr-h5">' + (b ? 'Modifier le budget' : 'Nouveau budget') + '</h2>' +
      '<div class="bg-deux"><div class="fr-input-group"><label class="fr-label" for="fb-int-' + id + '">Intitulé</label><input class="fr-input" id="fb-int-' + id + '" name="Intitule" required value="' + esc(v.Intitule || '') + '"' + (b ? '' : ' data-focus') + '></div>' +
      '<div class="fr-input-group"><label class="fr-label" for="fb-ex-' + id + '">' + 'Exercice</label><input class="fr-input" type="number" min="2000" max="2100" id="fb-ex-' + id + '" name="Exercice" value="' + esc(v.Exercice || '') + '"></div></div>';
    if (champBudget('Programme') || champBudget('BOP')) {
      h += '<div class="bg-deux">' + (champBudget('Programme') ? '<div class="fr-input-group"><label class="fr-label" for="fb-pg-' + id + '">Programme<span class="fr-hint-text">' + esc(K.AIDE.programme[1]) + '</span></label><input class="fr-input" id="fb-pg-' + id + '" name="Programme" value="' + esc(v.Programme || '') + '"></div>' : '') +
        (champBudget('BOP') ? '<div class="fr-input-group"><label class="fr-label" for="fb-bop-' + id + '">BOP<span class="fr-hint-text">' + esc(K.AIDE.bop[1]) + '</span></label><input class="fr-input" id="fb-bop-' + id + '" name="BOP" list="fb-bops" value="' + esc(v.BOP || '') + '"><datalist id="fb-bops">' + bops().map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist></div>' : '') + '</div>';
    }
    if (champBudget('Pluriannuel')) {
      var pl = v.Pluriannuel === true;
      h += '<div class="fr-checkbox-group fr-mb-2w"><input type="checkbox" id="fb-pl-' + id + '" name="Pluriannuel" data-pluriannuel="fb-efg-' + id + '"' + (pl ? ' checked' : '') + '><label class="fr-label" for="fb-pl-' + id + '">Budget pluriannuel<span class="fr-hint-text">' + esc(K.AIDE.pluriannuel[1]) + '</span></label></div>' +
        (champBudget('Exercice_fin') ? '<div class="bg-deux" id="fb-efg-' + id + '"' + (pl ? '' : ' hidden') + '><div class="fr-input-group"><label class="fr-label" for="fb-ef-' + id + '">Dernier exercice<span class="fr-hint-text">Facultatif. Chaque ligne indiquera ensuite son exercice.</span></label><input class="fr-input" type="number" min="2000" max="2100" id="fb-ef-' + id + '" name="Exercice_fin" value="' + esc(v.Exercice_fin || '') + '"></div><div></div></div>' : '');
    }
    if (avecProjet() && (data.Projets || []).length) {
      h += '<div class="bg-deux"><div class="fr-select-group"><label class="fr-label" for="fb-pr-' + id + '">Projet<span class="fr-hint-text">Les porteurs du projet font partie de l\'équipe du budget.</span></label><select class="fr-select" id="fb-pr-' + id + '" name="Projet" data-projet-volets="fb-vo-' + id + '"><option value="">Aucun</option>' +
        (data.Projets || []).map(function (p) { return '<option value="' + p.id + '"' + (num(v.Projet) === p.id ? ' selected' : '') + '>' + esc(p.Titre || 'Projet sans titre') + '</option>'; }).join('') + '</select></div>';
      if (avecVolet() && (data.Volets || []).length) h += '<div class="fr-select-group"><label class="fr-label" for="fb-vo-' + id + '">Volet du projet<span class="fr-hint-text">Les responsables du volet font partie de l\'équipe du budget.</span></label><select class="fr-select" id="fb-vo-' + id + '" name="Volet">' + optionsVolets(v.Projet, v.Volet) + '</select></div>';
      h += '</div>';
    }
    var champMt = '<div class="fr-input-group"><label class="fr-label" for="fb-mt-' + id + '">' + (optAecp() ? 'AE allouées (€)' : 'Montant alloué (€)') + '<span class="fr-hint-text">' + (optAecp() ? K.AIDE.ae[1] : 'L\'enveloppe disponible pour ce budget.') + '</span></label><input class="fr-input" inputmode="decimal" id="fb-mt-' + id + '" name="Montant_alloue" value="' + esc(v.Montant_alloue == null ? '' : v.Montant_alloue) + '"></div>';
    var champCp = champBudget('CP_alloues') ? '<div class="fr-input-group"><label class="fr-label" for="fb-cp-' + id + '">CP alloués (€)<span class="fr-hint-text">' + esc(K.AIDE.cp[1]) + ' Vide : égaux aux AE.</span></label><input class="fr-input" inputmode="decimal" id="fb-cp-' + id + '" name="CP_alloues" value="' + esc(v.CP_alloues ? v.CP_alloues : '') + '"></div>' : '';
    var champGe = '<div class="fr-input-group"><label class="fr-label" for="fb-ge-' + id + '">Gestionnaires<span class="fr-hint-text">Adresses de courriel, une par ligne. Vous en faites partie d\'office' + (b ? ' si vous avez créé ce budget' : '') + '.</span></label><textarea class="fr-input" rows="2" id="fb-ge-' + id + '" name="Gestionnaires">' + esc(v.Gestionnaires || '') + '</textarea></div>';
    h += champCp ? '<div class="bg-deux">' + champMt + champCp + '</div><div class="bg-deux">' + champGe + '<div></div></div>' : '<div class="bg-deux">' + champMt + champGe + '</div>';
    h +=       '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Communication<span class="fr-hint-text">Ce que voient les personnes hors de l\'équipe et la page publique. Les lignes ne sont jamais montrées.</span></legend>' +
      K.COMMUNICATION.map(function (c, i) {
        var aide = ['Le budget n\'apparaît qu\'à son équipe.', 'Le montant alloué et la part payée.', 'Le montant, la part payée et la répartition prévue par catégorie.'][i];
        return '<div class="fr-fieldset__element"><div class="fr-radio-group"><input type="radio" id="fb-co' + i + '-' + id + '" name="Communication" value="' + esc(c) + '"' + ((v.Communication || K.COMMUNICATION[0]) === c ? ' checked' : '') + '><label class="fr-label" for="fb-co' + i + '-' + id + '">' + esc(c) + '<span class="fr-hint-text">' + aide + '</span></label></div></div>';
      }).join('') + '</fieldset>' +
      '<div class="fr-input-group"><label class="fr-label" for="fb-msg-' + id + '">Message public<span class="fr-hint-text">Facultatif. Une phrase affichée avec le budget communiqué (par exemple l\'origine du financement).</span></label><textarea class="fr-input" rows="2" id="fb-msg-' + id + '" name="Message_public">' + esc(v.Message_public || '') + '</textarea></div>' +
      '<div class="fr-input-group"><label class="fr-label" for="fb-no-' + id + '">Notes de l\'équipe</label><textarea class="fr-input" rows="2" id="fb-no-' + id + '" name="Notes">' + esc(v.Notes || '') + '</textarea></div>' +
      '<ul class="fr-btns-group fr-btns-group--inline-sm fr-btns-group--sm"><li><button type="submit" class="fr-btn">Enregistrer</button></li><li><button type="button" class="fr-btn fr-btn--secondary" data-action="annuler-edition">Annuler</button></li></ul></form>';
    return h;
  }
  function lireFormulaireBudget(f) {
    var g = function (n) { var e = f.elements[n]; return e ? e.value : undefined; };
    var o = { Intitule: String(g('Intitule') || '').trim(), Exercice: num(g('Exercice')) || null, Montant_alloue: montantSaisi(g('Montant_alloue')),
      Gestionnaires: String(g('Gestionnaires') || '').trim(), Message_public: String(g('Message_public') || '').trim(), Notes: String(g('Notes') || '').trim() };
    var co = f.querySelector('input[name="Communication"]:checked'); o.Communication = co ? co.value : K.COMMUNICATION[0];
    if (f.elements.Programme) o.Programme = String(g('Programme') || '').trim();
    if (f.elements.BOP) o.BOP = String(g('BOP') || '').trim();
    if (f.elements.Exercice_fin) o.Exercice_fin = num(g('Exercice_fin')) || null;
    if (f.elements.Pluriannuel) { o.Pluriannuel = f.elements.Pluriannuel.checked; if (!o.Pluriannuel) o.Exercice_fin = f.elements.Exercice_fin ? null : undefined; if (o.Exercice_fin === undefined) delete o.Exercice_fin; }
    if (f.elements.CP_alloues) o.CP_alloues = montantSaisi(g('CP_alloues'));
    if (f.elements.Projet) o.Projet = num(g('Projet')) || 0;
    if (f.elements.Volet) o.Volet = num(g('Volet')) || 0;
    if (!DEMO) Object.keys(o).forEach(function (k) { if (!aColonne('Budgets', k)) delete o[k]; });
    return o;
  }

  // --- Fiche d'un budget ----------------------------------------------------------

  function vueFiche(b) {
    var retour = '<p class="fr-mb-2w"><button type="button" class="fr-link fr-icon-arrow-left-line fr-link--icon-left" data-vue="liste">Tous les budgets</button></p>';
    var rattache = [nomProjet(b), nomVolet(b)].filter(Boolean).join(' › ');
    var h = retour + '<div class="bg-titre-ligne"><div><h1 class="fr-h3 fr-mb-1v">' + esc(b.Intitule || 'Budget sans intitulé') + '</h1><p class="bg-papier">Fiche éditée le ' + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + '</p><p class="bg-gris">' + esc([rattache, (optBop() ? [b.Programme, b.BOP].filter(Boolean).join(' › ') : ''), b.Exercice ? (K.pluriannuel(b) ? 'Exercices ' + K.exercicesDe(b) : 'Exercice ' + b.Exercice) : ''].filter(Boolean).join(' · ')) + '</p></div>';
    if (!membre(b)) {
      h += '</div><div class="fr-callout fr-mb-3w"><p class="fr-callout__text">Vous ne faites pas partie de l\'équipe de ce budget : seules ses informations publiques sont visibles.</p></div>';
      var c = K.communication(b, null);
      return h + (c ? carteCommunication(c) : '<p class="bg-vide">Ce budget n\'est pas communiqué.</p>');
    }
    h += '<ul class="fr-btns-group fr-btns-group--inline-sm fr-btns-group--sm fr-btns-group--icon-left bg-actions gp-ecriture"><li><button type="button" class="fr-btn fr-btn--secondary fr-icon-edit-line fr-btn--icon-left" data-action="modifier-budget">Modifier</button></li>' +
      '<li><button type="button" class="fr-btn fr-btn--secondary fr-icon-refresh-line fr-btn--icon-left" data-action="reconduire-budget">Reconduire</button></li>' +
      '<li>' + window.ExportLab.bouton('budget', { csv: 'Lignes (CSV)', imprimer: 'Imprimer la fiche ou PDF' }, { petit: true }) + '</li>' +
      '<li><button type="button" class="fr-btn fr-btn--tertiary fr-icon-delete-line fr-btn--icon-left" data-action="supprimer-budget">Supprimer</button></li></ul></div>';
    if (etat.confirmer && etat.confirmer.type === 'budget') {
      var n = lignesDu(b).length;
      h += '<div class="fr-alert fr-alert--warning fr-mb-2w" role="alert"><h2 class="fr-alert__title">Supprimer ce budget ?</h2><p>Le budget' + (n ? ' et ses ' + n + ' ligne(s)' : '') + ' seront retirés du document. Grist garde l\'historique des modifications.</p>' +
        '<ul class="fr-btns-group fr-btns-group--inline-sm fr-btns-group--sm fr-mt-1w"><li><button type="button" class="fr-btn" data-action="confirmer-suppression-budget" data-focus>Supprimer</button></li><li><button type="button" class="fr-btn fr-btn--secondary" data-action="annuler-confirmation">Annuler</button></li></ul></div>';
    }
    if (etat.edition === b.id) h += formulaireBudget(b);
    var ls = lignesDu(b), t = K.totaux(b, ls);
    h += '<p>' + badgeCommunication(b) + ' ' + alertesBudget(t, b) + '</p>';
    var arr = function (n) { return Math.round(n * 100) / 100; };
    if (optAecp()) {
      h += '<h2 class="fr-h6 fr-mb-1w">' + terme('ae', 'Autorisations d\'engagement (AE)') + '</h2>' +
        chiffres([chiffre(euros(t.alloue), 'AE allouées'), chiffre(euros(t.prevu), 'AE prévues', t.depassePrevu ? 'orange' : ''), chiffre(euros(t.engage), 'AE engagées', t.depasseEngage ? 'rouge' : ''),
          chiffre(euros(t.reste), 'restent à engager', t.reste < 0 ? 'rouge' : '')]) +
        '<h2 class="fr-h6 fr-mb-1w">' + terme('cp', 'Crédits de paiement (CP)') + '</h2>' +
        chiffres([chiffre(euros(t.cpAlloues), 'CP alloués'), chiffre(euros(t.cpPrevus), 'CP prévus', t.depasseCpPrevus ? 'orange' : ''), chiffre(euros(t.paye), 'CP payés', t.depasseCp ? 'rouge' : ''),
          chiffre(euros(t.disponibleCp), 'CP disponibles', t.disponibleCp < 0 ? 'rouge' : ''), chiffre(euros(t.restePayer), 'restent à payer (engagé non payé)')]);
    } else {
      h += chiffres([chiffre(euros(t.alloue), 'alloués'), chiffre(euros(t.prevu), 'prévus', t.depassePrevu ? 'orange' : ''), chiffre(euros(t.engage), 'engagés', t.depasseEngage ? 'rouge' : ''), chiffre(euros(t.paye), 'payés'), chiffre(euros(t.reste), 'restent à engager', t.reste < 0 ? 'rouge' : '')]);
    }
    if (t.recettesPrevues || t.recettesEncaissees) h += '<p class="fr-text--sm">Recettes et cofinancements : ' + euros(t.recettesPrevues) + ' attendus, ' + euros(t.recettesEncaissees) + ' encaissés.</p>';
    h += jauge(t);
    if (t.depasseEngage) h += '<div class="fr-alert fr-alert--error fr-alert--sm fr-mt-2w"><p>' + (optAecp() ? 'Les AE engagées dépassent les AE allouées' : 'L\'engagé dépasse l\'enveloppe') + ' de ' + euros(arr(t.engage - t.alloue)) + '.</p></div>';
    else if (t.depassePrevu) h += '<div class="fr-alert fr-alert--warning fr-alert--sm fr-mt-2w"><p>' + (optAecp() ? 'Les AE prévues dépassent les AE allouées' : 'Le prévu dépasse l\'enveloppe') + ' de ' + euros(arr(t.prevu - t.alloue)) + '.</p></div>';
    if (optAecp()) {
      if (t.depasseCp) h += '<div class="fr-alert fr-alert--error fr-alert--sm fr-mt-2w"><p>Les CP payés dépassent les CP alloués de ' + euros(arr(t.paye - t.cpAlloues)) + '.</p></div>';
      else if (t.depasseCpPrevus) h += '<div class="fr-alert fr-alert--warning fr-alert--sm fr-mt-2w"><p>Les CP prévus dépassent les CP alloués de ' + euros(arr(t.cpPrevus - t.cpAlloues)) + '.</p></div>';
      if (t.nonCouvert) h += '<div class="fr-alert fr-alert--' + (K.pluriannuel(b) ? 'info' : 'warning') + ' fr-alert--sm fr-mt-2w"><p>Le reste à payer (' + euros(t.restePayer) + ') dépasse les CP disponibles (' + euros(Math.max(t.disponibleCp, 0)) + ')' +
        (K.pluriannuel(b) ? ' : il sera couvert par les CP des exercices suivants.' : ', et le budget ne court que sur un exercice : prévoyez les CP nécessaires' + (optPluri() ? ' ou cochez « Budget pluriannuel » s\'il court sur plusieurs exercices.' : '.')) + '</p></div>';
    }
    if (optPluri() && K.pluriannuel(b)) h += blocEcheancier(b, ls);
    if (C.rythme) h += blocRythme(b, ls);
    h += comprendre(false) + (C.repartition ? blocRepartition(ls) : '') + blocLignes(b, ls);
    var c2 = K.communication(b, ls);
    h += '<section class="bg-bloc bg-ecran"><h2 class="fr-h5">Ce que voit le public</h2>' + (c2 ? carteCommunication(c2) :
      '<p class="bg-vide">Ce budget n\'est pas communiqué : il n\'apparaît qu\'à son équipe. Modifiez-le pour le communiquer.</p>') + '</section>';
    if (b.Notes) h += '<section class="bg-bloc"><h2 class="fr-h5">Notes de l\'équipe</h2><p class="bg-pre">' + esc(b.Notes) + '</p></section>';
    return h;
  }

  // --- Rythme de la dépense ---------------------------------------------------------
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function blocRythme(b, ls) {
    var r = K.rythme(b, ls, Date.now() / 1000);
    if (!r) return '';
    var W = Math.max(200, Math.min(860, (app.clientWidth ? app.clientWidth - 2 * parseFloat(getComputedStyle(app).paddingLeft || 0) : 800) - 44)), petit = W < 520, H = petit ? 240 : 290, g = { l: petit ? 52 : 74, r: petit ? 12 : 96, t: 34, b: 30 };
    var max = Math.max(r.alloue, r.engage, r.projete || 0) * 1.04, pas = Math.pow(10, Math.floor(Math.log(max / 4) / Math.LN10)); pas = [1, 2, 2.5, 5, 10].map(function (k) { return k * pas; }).filter(function (k) { return max / k <= 5; })[0];
    var x = function (p) { return Math.round((g.l + p * (W - g.l - g.r)) * 10) / 10; }, y = function (v) { return Math.round((H - g.b - v / max * (H - g.t - g.b)) * 10) / 10; };
    var court = function (v) { return petit && v >= 1000 ? (v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' k€' : euros(v); };
    var s = '';
    for (var v = 0; v <= max; v += pas) s += '<line class="bg-ry-grille" x1="' + g.l + '" x2="' + x(1) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="bg-ry-axe" text-anchor="end" x="' + (g.l - 8) + '" y="' + (y(v) + 4) + '">' + esc(court(v)) + '</text>';
    MOIS.forEach(function (m, i) { if (i % (petit ? 3 : 2) === 0) s += '<text class="bg-ry-axe" x="' + x(i / 12) + '" y="' + (H - 8) + '">' + m + '</text>'; });
    s += '<line class="bg-ry-regulier" x1="' + x(0) + '" y1="' + y(0) + '" x2="' + x(1) + '" y2="' + y(r.alloue) + '"/>' + (petit ? '' : '<text class="bg-ry-axe" x="' + (x(0.34) - 10) + '" text-anchor="end" y="' + (y(r.alloue * 0.34) - 8) + '">Dépense régulière</text>') +
      '<line class="bg-ry-enveloppe" x1="' + x(0) + '" x2="' + x(1) + '" y1="' + y(r.alloue) + '" y2="' + y(r.alloue) + '"/><text class="bg-ry-fort" x="' + (x(0) + 4) + '" y="' + (y(r.alloue) - 8) + '">Enveloppe : ' + esc(euros(r.alloue)) + '</text>';
    var d = 'M' + x(0) + ' ' + y(r.sansDate); r.points.forEach(function (p) { d += 'L' + x(p.part) + ' ' + y(p.engage); });
    s += '<path class="bg-ry-engage" d="' + d + '"/>';
    var fx = x(r.points[r.points.length - 1].part), fy = y(r.engage), haut = fy - 12 < g.t + 10;
    if (r.projete !== null) s += '<line class="bg-ry-projete" x1="' + fx + '" y1="' + fy + '" x2="' + x(1) + '" y2="' + y(r.projete) + '"/><circle class="bg-ry-fin" cx="' + x(1) + '" cy="' + y(r.projete) + '" r="5"/>' +
      (petit ? '' : '<text class="bg-ry-bleu" x="' + (x(1) + 10) + '" y="' + (y(r.projete) - 2) + '">' + esc(euros(Math.round(r.projete / 100) * 100)) + '</text><text class="bg-ry-axe" x="' + (x(1) + 10) + '" y="' + (y(r.projete) + 14) + '">fin décembre</text>');
    s += '<circle class="bg-ry-point" cx="' + fx + '" cy="' + fy + '" r="5"/><text class="bg-ry-bleu" x="' + fx + '" y="' + (fy + (haut || r.engage < r.alloue * r.part ? 20 : -12)) + '" text-anchor="' + (fx > W * 0.7 ? 'end' : fx < g.l + 60 ? 'start' : 'middle') + '">Engagé : ' + esc(euros(r.engage)) + '</text>';
    var ecart = euros(Math.round(Math.abs(r.ecart || 0) / (Math.abs(r.ecart) >= 1000 ? 100 : 10)) * (Math.abs(r.ecart) >= 1000 ? 100 : 10));
    var phrase = r.clos ? (r.avis === 'reste' ? '<strong>' + euros(r.ecart) + ' n\'ont pas été engagés</strong> sur l\'exercice ' + r.exercice + '.' : r.avis === 'depasse' ? 'L\'engagé a dépassé l\'enveloppe.' : 'L\'enveloppe a été engagée presque en entier.')
      : r.projete === null ? 'Trop tôt dans l\'année pour prolonger la courbe : la projection s\'affiche à partir de mars.'
        : r.avis === 'reste' ? 'À ce rythme, <strong>' + ecart + ' resteraient sans emploi</strong> au 31 décembre.' : r.avis === 'depasse' ? 'À ce rythme, <strong>l\'enveloppe serait dépassée de ' + ecart + '</strong> au 31 décembre.' : 'À ce rythme, l\'enveloppe serait engagée presque en entier au 31 décembre.';
    var resume = 'Engagé cumulé en ' + r.exercice + ' : ' + euros(r.engage) + ' sur ' + euros(r.alloue) + '. Les valeurs par mois sont dans le tableau qui suit.';
    return '<section class="bg-bloc bg-bloc-rythme"><h2 class="fr-h5">Rythme de la dépense</h2><svg class="bg-rythme" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(resume) + '">' + s + '</svg>' +
      '<div class="fr-alert fr-alert--' + (r.avis === 'depasse' ? 'warning' : 'info') + ' fr-alert--sm fr-mt-1w"><p>' + phrase + '</p></div>' +
      '<p class="fr-text--xs bg-gris fr-mt-1w fr-mb-1w">' + (r.projete !== null ? 'La projection prolonge l\'allure moyenne depuis janvier : c\'est un repère, pas une prévision comptable. ' : '') + (r.sansDate ? euros(r.sansDate) + ' engagés sans date sont comptés dès janvier.' : '') + '</p>' +
      '<details class="bg-ecran"><summary class="fr-text--sm">Voir les valeurs par mois</summary><div class="fr-table fr-table--sm fr-table--no-caption bg-table"><div class="fr-table__wrapper"><div class="fr-table__container"><div class="fr-table__content"><table><caption>Engagé cumulé par mois</caption><thead><tr><th scope="col">Mois</th><th scope="col" class="bg-num">Engagé cumulé</th><th scope="col" class="bg-num">Dépense régulière</th></tr></thead><tbody>' +
      r.points.map(function (p) { return '<tr><td>' + MOIS[p.mois] + ' ' + r.exercice + '</td><td class="bg-num">' + euros(p.engage) + '</td><td class="bg-num">' + euros(Math.round(r.alloue * p.part)) + '</td></tr>'; }).join('') + '</tbody></table></div></div></div></div></details></section>';
  }

  // --- Importer des lignes : même parcours que l'import de l'annuaire -----------------
  var CHAMPS_IMPORT = [['Libelle', 'Libellé', /^(libelle|objet|intitule|designation|description|nature de la depense)/], ['Montant_engage', 'Engagé', /(engage|commande|montant ttc|montant)/], ['Montant_prevu', 'Prévu', /(prevu|previsionnel|devis|estim)/], ['Montant_paye', 'Payé', /(paye|regle|liquide|mandate|facture ttc)/],
    ['Date', 'Date', /date/], ['Tiers', 'Tiers', /(tiers|fournisseur|prestataire|beneficiaire|societe)/], ['Reference', 'Référence', /(reference|^ref|numero|n° |bon de commande|piece$)/], ['Categorie', 'Catégorie', /(categorie|compte|nature)/]];
  function simple(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  function champsImport() { var A = optAecp(); return CHAMPS_IMPORT.map(function (c) { return [c[0], A && c[0] === 'Montant_engage' ? 'AE engagées' : A && c[0] === 'Montant_prevu' ? 'AE prévues' : A && c[0] === 'Montant_paye' ? 'CP payés' : c[1], c[2]]; }); }
  function demarrerImport(texte, nom) {
    var c = window.ImportLab.lire(texte), corr = {}, pris = {};
    // Les colonnes les plus reconnaissables d'abord : « Montant payé » ne doit pas être pris pour l'engagé.
    ['Montant_paye', 'Montant_prevu', 'Montant_engage', 'Libelle', 'Date', 'Tiers', 'Reference', 'Categorie'].forEach(function (k) {
      var re = CHAMPS_IMPORT.filter(function (x) { return x[0] === k; })[0][2], i = c.entetes.findIndex(function (e, n) { return !pris[n] && re.test(simple(e)); });
      if (i >= 0) { corr[k] = i; pris[i] = 1; }
    });
    etat.imp = { budget: etat.budget, nom: nom, entetes: c.entetes, lignes: c.lignes, corr: corr, doublons: false };
    rendre();
  }
  function cleLigne(l) { return simple(l.Libelle) + '|' + (K.nombre(l.Montant_engage) || K.nombre(l.Montant_prevu) || K.nombre(l.Montant_paye)) + '|' + (l.Date || ''); }
  function analyserImport() {
    var imp = etat.imp, b = budget(imp.budget), deja = {}, refs = {}, cats = {};
    lignesDu(b).forEach(function (l) { deja[cleLigne(l)] = 1; deja[cleLigne(Object.assign({}, l, { Date: null }))] = 1; if (l.Reference) refs[simple(l.Reference) + '|' + simple(l.Libelle)] = 1; });
    C.categories.forEach(function (c) { cats[simple(c)] = c; });
    var autre = C.categories.filter(function (c) { return simple(c) === 'autre'; })[0] || '';
    return imp.lignes.map(function (cells, n) {
      var val = function (k) { var i = imp.corr[k]; return i === undefined ? '' : String(cells[i] || '').trim(); }, r = { n: n + 2, l: { Libelle: val('Libelle'), Nature: 'Dépense', Tiers: val('Tiers'), Reference: val('Reference') }, vu: '' };
      var montants = ['Montant_engage', 'Montant_prevu', 'Montant_paye'], lus = montants.map(function (k) { return window.ImportLab.montant(val(k)); }), d = window.ImportLab.date(val('Date'));
      montants.forEach(function (k, i) { r.l[k] = lus[i]; if (!r.vu && val(k)) r.vu = lus[i] === lus[i] ? euros(lus[i]) : val(k); });
      r.l.Date = d; r.date = d === d ? dateTexte(d) : val('Date');
      r.l.Categorie = cats[simple(val('Categorie'))] || (val('Categorie') ? autre : '');
      if (!r.l.Libelle) { r.statut = 'erreur'; r.raison = 'Libellé manquant'; }
      else if (lus.some(function (m) { return m !== m; })) { r.statut = 'erreur'; r.raison = 'Montant illisible'; }
      else if (lus.every(function (m) { return m === null; })) { r.statut = 'erreur'; r.raison = 'Aucun montant'; }
      else if (d !== d) { r.statut = 'erreur'; r.raison = 'Date illisible'; }
      else {
        var k = cleLigne(r.l), kr = r.l.Reference ? simple(r.l.Reference) + '|' + simple(r.l.Libelle) : null;
        r.statut = deja[k] || (kr && refs[kr]) ? 'existe' : 'nouvelle';
        deja[k] = 1; if (kr) refs[kr] = 1;
      }
      return r;
    });
  }
  function blocImport(b) {
    var imp = etat.imp, h = '<section class="bg-bloc bg-import gp-ecriture"><h2 class="fr-h5" id="bg-import-titre" tabindex="-1">Importer des lignes de dépense</h2>' +
      '<p>Un fichier CSV enregistré depuis un tableur ou un autre logiciel (séparateur point-virgule ou virgule, première ligne = noms des colonnes). Rien n\'est écrit avant votre validation.</p>' +
      '<div class="fr-upload-group fr-mb-3w"><label class="fr-label" for="imp-fichier">Fichier CSV<span class="fr-hint-text">Le fichier est lu dans votre navigateur ; il n\'est envoyé nulle part.</span></label><input class="fr-upload" type="file" id="imp-fichier" accept=".csv,text/csv,text/plain"></div>' +
      '<details class="fr-mb-3w"><summary>Ou coller le contenu</summary><div class="fr-input-group"><label class="fr-label" for="imp-texte">Contenu CSV</label><textarea class="fr-input" id="imp-texte" rows="6"></textarea></div><button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-action="lire-texte">Lire ce contenu</button></details>';
    var quitter = '<button type="button" class="fr-btn fr-btn--secondary" data-action="abandonner-import">Abandonner</button>';
    if (!imp.lignes) return h + quitter + '</section>';
    if (!imp.lignes.length) return h + '<p>Le fichier ne contient aucune ligne de données.</p>' + quitter + '</section>';
    h += '<h3 class="fr-h6">Correspondance des colonnes</h3><p class="fr-text--sm">' + imp.lignes.length + ' ligne(s) lue(s)' + (imp.nom ? ' dans ' + esc(imp.nom) : '') + '. Indiquez pour chaque champ la colonne du fichier. Un libellé et un montant sont obligatoires.</p><div class="bg-import__champs">' +
      champsImport().map(function (c) {
        return '<div class="fr-select-group"><label class="fr-label" for="imp-' + c[0] + '">' + esc(c[1]) + '</label><select class="fr-select" id="imp-' + c[0] + '" data-corr="' + c[0] + '"><option value="">Ignorer</option>' +
          imp.entetes.map(function (e, i) { return '<option value="' + i + '"' + (imp.corr[c[0]] === i ? ' selected' : '') + '>' + esc(e || 'Colonne ' + (i + 1)) + '</option>'; }).join('') + '</select></div>';
      }).join('') + '</div><div class="fr-checkbox-group fr-mb-2w"><input type="checkbox" id="imp-doub" data-imp-doublons' + (imp.doublons ? ' checked' : '') + '><label class="fr-label" for="imp-doub">Importer aussi les lignes déjà présentes<span class="fr-hint-text">Même libellé, même montant et même date, ou même référence.</span></label></div>';
    var an = analyserImport(), n = { nouvelle: 0, existe: 0, erreur: 0 }; an.forEach(function (r) { n[r.statut]++; });
    var a = n.nouvelle + (imp.doublons ? n.existe : 0);
    h += '<h3 class="fr-h6">Aperçu</h3><p role="status">' + n.nouvelle + ' nouvelle(s), ' + n.existe + ' déjà présente(s), ' + n.erreur + ' en erreur.</p>' +
      '<div class="fr-table fr-table--sm fr-table--no-caption bg-table"><div class="fr-table__wrapper"><div class="fr-table__container" tabindex="0" role="group" aria-label="Tableau, défilement horizontal possible"><div class="fr-table__content"><table><caption>Aperçu de l\'import</caption><thead><tr><th scope="col">Ligne</th><th scope="col">Libellé</th><th scope="col">Tiers</th><th scope="col">Date</th><th scope="col" class="bg-num">Montant</th><th scope="col">Résultat</th></tr></thead><tbody>' +
      an.slice(0, 200).map(function (r) { return '<tr><td>' + r.n + '</td><td>' + esc(r.l.Libelle) + '</td><td>' + esc(r.l.Tiers) + '</td><td>' + esc(r.date) + '</td><td class="bg-num">' + esc(r.vu) + '</td><td>' + (r.statut === 'nouvelle' ? badge('Nouvelle', 'success') : r.statut === 'existe' ? badge('Déjà présente', 'info') : badge(r.raison, 'error')) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div></div></div>' + (an.length > 200 ? '<p class="fr-text--sm">Seules les 200 premières lignes sont affichées.</p>' : '') +
      '<ul class="fr-btns-group fr-btns-group--inline-md fr-mt-2w"><li><button type="button" class="fr-btn" data-action="importer-lignes"' + (a ? '' : ' disabled') + '>' + (a > 1 ? 'Importer ' + a + ' lignes' : a ? 'Importer 1 ligne' : 'Aucune ligne à importer') + '</button></li><li>' + quitter + '</li></ul>';
    return h + '</section>';
  }
  function importerLignes() {
    var imp = etat.imp, l = analyserImport().filter(function (r) { return r.statut === 'nouvelle' || (imp.doublons && r.statut === 'existe'); });
    if (!l.length) return;
    var cols = { Budget: l.map(function () { return imp.budget; }) };
    ['Libelle', 'Nature', 'Categorie', 'Montant_prevu', 'Montant_engage', 'Montant_paye', 'Date', 'Tiers', 'Reference'].forEach(function (c) { if (DEMO || aColonne('Budget_lignes', c)) cols[c] = l.map(function (r) { return r.l[c]; }); });
    executer([['BulkAddRecord', 'Budget_lignes', l.map(function () { return null; }), cols]], l.length > 1 ? l.length + ' lignes importées.' : '1 ligne importée.', function () { etat.imp = null; });
  }

  function barres(items, total, cle) {
    return '<ul class="bg-barres">' + items.map(function (x) {
      var p = total > 0 ? Math.round(100 * x[cle] / total) : 0;
      return '<li><span class="bg-barres__lib">' + esc(x.categorie) + '</span><span class="bg-barres__piste" aria-hidden="true"><span style="width:' + Math.min(100, p) + '%"></span></span><span class="bg-barres__val">' + euros(x[cle]) + ' · ' + p + ' %</span></li>';
    }).join('') + '</ul>';
  }
  function blocEcheancier(b, ls) {
    var e = K.echeancier(ls), A = optAecp();
    if (!e.length) return '';
    var tot = e.reduce(function (s, x) { s.prevu += x.prevu; s.engage += x.engage; s.cpPrevus += x.cpPrevus; s.paye += x.paye; return s; }, { prevu: 0, engage: 0, cpPrevus: 0, paye: 0 });
    var r2 = function (n) { return euros(Math.round(n * 100) / 100); };
    var th = function (t) { return '<th scope="col" class="bg-num">' + t + '</th>'; };
    var cel = function (x, tag) { return A ? '<td class="bg-num">' + r2(x.engage) + '</td><td class="bg-num">' + r2(x.cpPrevus) + '</td><td class="bg-num">' + r2(x.paye) + '</td><td class="bg-num">' + r2(x.cpPrevus - x.paye) + '</td>' :
      '<td class="bg-num">' + r2(x.prevu) + '</td><td class="bg-num">' + r2(x.engage) + '</td><td class="bg-num">' + r2(x.paye) + '</td>'; };
    return '<section class="bg-bloc"><h2 class="fr-h5">Échéancier par exercice</h2>' +
      '<p class="fr-text--sm bg-gris">' + (A ? 'Les AE sont comptées à l\'exercice d\'engagement, les CP à l\'exercice de paiement. Une ligne par exercice pour un engagement qui se paie sur plusieurs années.' : 'Les montants de chaque ligne sont comptés à l\'exercice indiqué sur la ligne.') + '</p>' +
      '<div class="fr-table fr-table--sm fr-table--no-caption bg-table"><div class="fr-table__wrapper"><div class="fr-table__container" tabindex="0" role="group" aria-label="Tableau, défilement horizontal possible"><div class="fr-table__content"><table><caption>Échéancier par exercice</caption><thead><tr><th scope="col">Exercice</th>' +
      (A ? th('AE engagées') + th('CP prévus') + th('CP payés') + th('CP restant à payer') : th('Prévu') + th('Engagé') + th('Payé')) + '</tr></thead><tbody>' +
      e.map(function (x) { return '<tr><td>' + (x.exercice || '<span class="bg-gris">Sans exercice</span>') + '</td>' + cel(x) + '</tr>'; }).join('') +
      '<tr class="bg-total-ligne"><th scope="row">Total</th>' + cel(tot) + '</tr></tbody></table></div></div></div></div></section>';
  }
  function blocRepartition(ls) {
    var r = K.repartition(ls, C.categories);
    if (!r.length) return '';
    var total = r.reduce(function (s, x) { return s + x.prevu; }, 0);
    return '<section class="bg-bloc"><h2 class="fr-h5">Répartition des dépenses prévues</h2>' + barres(r, total, 'prevu') +
      '<div class="fr-table fr-table--sm fr-table--no-caption bg-table"><div class="fr-table__wrapper"><div class="fr-table__container" tabindex="0" role="group" aria-label="Tableau, défilement horizontal possible"><div class="fr-table__content"><table><caption>Répartition par catégorie</caption><thead><tr><th scope="col">Catégorie</th><th scope="col" class="bg-num">Prévu</th><th scope="col" class="bg-num">Engagé</th><th scope="col" class="bg-num">Payé</th></tr></thead><tbody>' +
      r.map(function (x) { return '<tr><td>' + esc(x.categorie) + '</td><td class="bg-num">' + euros(x.prevu) + '</td><td class="bg-num">' + euros(x.engage) + '</td><td class="bg-num">' + euros(x.paye) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div></div></div></section>';
  }

  // --- Reconduire un budget l'année suivante ----------------------------------------

  // Le budget d'origine n'est jamais modifié. Le nouveau garde l'équipe, mais n'est pas communiqué tant qu'on ne le décide pas.
  function reconduire(b) {
    var base = num(b.Exercice) || anneeCourante(), fin = K.pluriannuel(b) ? Math.max(base, num(b.Exercice_fin)) : base, an = fin + 1, decalage = an - base;
    var ls = lignesDu(b).filter(function (l) { return !l.Annule; }), rattache = [num(b.Projet) ? 'Projet' : '', num(b.Volet) ? 'volet' : '', optBop() && b.BOP ? 'BOP' : '', optBop() && b.Programme ? 'programme' : ''].filter(Boolean);
    var lib = rattache.length > 1 ? rattache.slice(0, -1).join(', ') + ' et ' + rattache[rattache.length - 1] : rattache[0] || '';
    function caseACocher(n, texte, aide, coche) {
      return '<div class="fr-fieldset__element"><div class="fr-checkbox-group"><input type="checkbox" id="rc-' + n + '" name="' + n + '"' + (coche ? ' checked' : '') + '><label class="fr-label" for="rc-' + n + '">' + esc(texte) + (aide ? '<span class="fr-hint-text">' + esc(aide) + '</span>' : '') + '</label></div></div>';
    }
    window.ErgoLab.modale({
      titre: 'Reconduire ce budget en ' + an, valider: 'Créer le budget ' + an,
      corps: '<p>Un nouveau budget est créé, avec la même équipe. Celui de ' + (fin > base ? base + '-' + fin : base) + ' ne change pas.</p>' +
        '<div class="fr-input-group"><label class="fr-label" for="rc-Intitule">Intitulé</label><input class="fr-input" id="rc-Intitule" name="Intitule" required value="' + esc(b.Intitule || '') + '"></div>' +
        '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend">Reprendre</legend>' +
        (lib ? caseACocher('rattachement', lib.charAt(0).toUpperCase() + lib.slice(1), '', true) : '') + caseACocher('montants', 'Montants alloués', '', false) +
        (ls.length ? caseACocher('lignes', ls.length > 1 ? 'Les ' + ls.length + ' lignes prévues, remises à zéro' : 'La ligne prévue, remise à zéro', 'Les montants prévus sont gardés, l\'engagé et le payé effacés, les dates décalées.', true) : '') + '</fieldset>',
      surValider: function (f) {
        var coche = function (n) { return !!(f.elements[n] && f.elements[n].checked); }, r = coche('rattachement');
        var o = { Intitule: f.elements.Intitule.value.trim(), Exercice: an, Gestionnaires: b.Gestionnaires || '', Communication: K.COMMUNICATION[0], Montant_alloue: coche('montants') ? b.Montant_alloue : null };
        if (!o.Intitule) { window.ErgoLab.erreur(f.elements.Intitule, 'Renseignez « Intitulé ».'); return false; }
        if (champBudget('CP_alloues')) o.CP_alloues = coche('montants') ? b.CP_alloues : null;
        if (champBudget('Pluriannuel') && K.pluriannuel(b)) { o.Pluriannuel = true; if (champBudget('Exercice_fin')) o.Exercice_fin = fin + decalage; }
        if (r) { if (num(b.Projet)) o.Projet = num(b.Projet); if (num(b.Volet)) o.Volet = num(b.Volet); if (champBudget('Programme')) o.Programme = b.Programme || ''; if (champBudget('BOP')) o.BOP = b.BOP || ''; }
        if (!DEMO) Object.keys(o).forEach(function (k) { if (!aColonne('Budgets', k)) delete o[k]; });
        creerReconduction(o, coche('lignes') ? ls : [], decalage, b);
      }
    });
  }
  function dateDecalee(sec, ans) { var d = new Date(sec * 1000); return Date.UTC(d.getUTCFullYear() + ans, d.getUTCMonth(), d.getUTCDate()) / 1000; }
  function creerReconduction(o, ls, decalage) {
    var nouveau = null;
    return ecrire([['AddRecord', 'Budgets', null, o]]).then(function (res) {
      nouveau = res && res.retValues && res.retValues[0];
      if (!nouveau || !ls.length) return null;
      return ecrire(ls.map(function (l) {
        var n = { Budget: nouveau, Libelle: l.Libelle || '', Nature: l.Nature || 'Dépense', Categorie: l.Categorie || '', Montant_prevu: l.Montant_prevu, Tiers: l.Tiers || '' };
        if (l.Date) n.Date = dateDecalee(l.Date, decalage);
        if (num(l.Exercice) && champLigne('Exercice')) n.Exercice = num(l.Exercice) + decalage;
        if (champLigne('CP_prevus')) n.CP_prevus = l.CP_prevus;
        if (!DEMO) Object.keys(n).forEach(function (k) { if (!aColonne('Budget_lignes', k)) delete n[k]; });
        return ['AddRecord', 'Budget_lignes', null, n];
      }));
    }).then(function () { return { type: 'success', texte: 'Budget ' + o.Exercice + ' créé' + (ls.length ? ' avec ' + ls.length + ' ligne' + (ls.length > 1 ? 's' : '') : '') + '. Il n\'est pas communiqué : décidez-le dans « Modifier ».' }; },
      function (err) { return { type: 'error', texte: (nouveau ? 'Le budget est créé, mais ses lignes n\'ont pas été reprises. ' : '') + messageRefus(err) }; })
      .then(function (alerte) { return (DEMO ? Promise.resolve() : charger()).then(function () { etat.alerte = alerte; if (nouveau) { etat.vue = 'fiche'; etat.budget = nouveau; etat.edition = null; etat.ligne = null; etat.filtreLignes = ''; } rendre(); window.scrollTo(0, 0); }); });
  }

  // Export de la fiche affichée (équipe du budget seulement : la fiche n'est montrée qu'à elle).
  window.ExportLab.definir('budget', {
    imprimer: function () { window.print(); },
    csv: function () {
      var b = budget(etat.budget), A = optAecp(), P = lignePluri(b);
      return window.ExportLab.csv('budget-' + (b.Intitule || b.id), [['Libellé', 'Nature', 'Catégorie', 'Date'].concat(P ? ['Exercice'] : [], A ? ['AE prévues (€)', 'AE engagées (€)', 'CP prévus (€)', 'CP payés (€)'] : ['Prévu (€)', 'Engagé (€)', 'Payé (€)'], ['État', 'Tiers', 'Référence'])].concat(lignesDu(b).map(function (l) {
        return [l.Libelle || '', l.Nature || '', l.Categorie || '', dateTexte(l.Date)].concat(P ? [num(l.Exercice) || ''] : [], [K.nombre(l.Montant_prevu), K.nombre(l.Montant_engage)], A ? [K.nombre(l.CP_prevus)] : [], [K.nombre(l.Montant_paye), etatLigne(l), l.Tiers || '', l.Reference || '']);
      })));
    }
  });

  var ETATS = ['Prévu', 'Engagé', 'Payé en partie', 'Payé', 'Attendu', 'Acquis', 'Encaissé en partie', 'Encaissé', 'Annulé'];
  // État calculé par Grist s'il est lisible, sinon le même calcul ici (démonstration, colonne absente).
  function etatLigne(l) { return l.Etat && ETATS.indexOf(l.Etat) >= 0 ? l.Etat : K.etat(l); }
  var COULEUR_ETAT = { 'Payé': 'success', 'Encaissé': 'success', 'Payé en partie': 'info', 'Encaissé en partie': 'info', 'Engagé': 'info', 'Acquis': 'info', 'Prévu': '', 'Attendu': '', 'Annulé': 'error' };
  function blocLignes(b, ls) {
    if (etat.imp && etat.imp.budget === b.id && !PUBLIC) return blocImport(b);
    var f = etat.filtreLignes;
    var vues = ls.filter(function (l) {
      if (f === 'Dépense') return l.Nature !== 'Recette';
      if (f === 'Recette') return l.Nature === 'Recette';
      if (f === 'ouvertes') return !l.Annule && ['Payé', 'Encaissé'].indexOf(etatLigne(l)) < 0;
      return true;
    }).sort(function (a, c) { return (num(a.Date) - num(c.Date)) || (a.id - c.id); });
    var h = '<section class="bg-bloc"><div class="bg-titre-ligne"><h2 class="fr-h5">Dépenses et recettes</h2>' +
      '<div class="lab-gestes"><button type="button" class="fr-btn fr-btn--sm fr-icon-add-line fr-btn--icon-left gp-ecriture" data-action="nouvelle-ligne">Ajouter une ligne</button>' + (PUBLIC ? '' : '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary fr-icon-upload-line fr-btn--icon-left gp-ecriture" data-action="ouvrir-import">Importer un fichier</button>') + '</div></div>';
    if (etat.ligne === 'nouvelle') h += formulaireLigne(b, null);
    h += '<div class="fr-select-group bg-filtre-lignes"><label class="fr-label" for="bg-fl">Afficher</label><select class="fr-select" id="bg-fl" data-filtre-lignes>' +
      [['', 'Toutes les lignes'], ['Dépense', 'Dépenses'], ['Recette', 'Recettes et cofinancements'], ['ouvertes', 'Lignes non soldées']].filter(function (o) { return o[0] !== 'Recette' || C.recettes || lignesDu(b).some(function (l) { return l.Nature === 'Recette'; }); }).map(function (o) {
        return '<option value="' + o[0] + '"' + (f === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
    if (!vues.length) return h + '<p class="bg-vide">' + (ls.length ? 'Aucune ligne pour ce filtre.' : 'Aucune ligne pour l\'instant. Ajoutez les dépenses prévues, puis faites-les avancer : engagé (commande, convention), payé (facture réglée).') + '</p></section>';
    var A = optAecp(), P = lignePluri(b), compact = A || optPluri();
    h += '<div class="fr-table fr-table--sm fr-table--no-caption bg-table bg-table--serre"><div class="fr-table__wrapper"><div class="fr-table__container" tabindex="0" role="group" aria-label="Tableau, défilement horizontal possible"><div class="fr-table__content"><table><caption>Lignes du budget</caption><thead><tr>' +
      '<th scope="col">Libellé</th>' + (compact ? '' : '<th scope="col">Catégorie</th><th scope="col">Date</th>') + (P ? '<th scope="col">Exercice</th>' : '') + (A ? '<th scope="col" class="bg-num">AE prévues</th><th scope="col" class="bg-num">AE engagées</th><th scope="col" class="bg-num">CP prévus</th><th scope="col" class="bg-num">CP payés</th>' :
        '<th scope="col" class="bg-num">Prévu</th><th scope="col" class="bg-num">Engagé</th><th scope="col" class="bg-num">Payé</th>') + '<th scope="col">État</th><th scope="col"><span class="fr-sr-only">Actions</span></th></tr></thead><tbody>';
    vues.forEach(function (l) {
      if (etat.ligne === l.id) { h += '<tr><td colspan="9">' + formulaireLigne(b, l) + '</td></tr>'; return; }
      var e = etatLigne(l);
      h += '<tr' + (l.Annule ? ' class="bg-annule"' : '') + '><td>' + esc(l.Libelle || 'Sans libellé') + (l.Nature === 'Recette' ? ' ' + badge('Recette', 'purple-glycine') : '') +
        (l.Tiers || l.Reference || (compact && (l.Categorie || l.Date)) ? '<br><span class="fr-text--xs bg-gris">' + esc((compact ? [l.Categorie, dateTexte(l.Date), l.Tiers, l.Reference] : [l.Tiers, l.Reference]).filter(Boolean).join(' · ')) + '</span>' : '') + '</td>' +
        (compact ? '' : '<td>' + esc(l.Categorie || '') + '</td><td>' + esc(dateTexte(l.Date)) + '</td>') + (P ? '<td>' + (num(l.Exercice) || '') + '</td>' : '') +
        '<td class="bg-num">' + euros(K.nombre(l.Montant_prevu)) + '</td><td class="bg-num">' + euros(K.nombre(l.Montant_engage)) + '</td>' + (A ? '<td class="bg-num">' + euros(K.nombre(l.CP_prevus)) + '</td>' : '') + '<td class="bg-num">' + euros(K.nombre(l.Montant_paye)) + '</td>' +
        '<td>' + badge(e, COULEUR_ETAT[e]) + '</td><td class="bg-outils gp-ecriture">';
      if (etat.confirmer && etat.confirmer.type === 'ligne' && etat.confirmer.id === l.id) {
        h += '<span class="fr-text--sm">Supprimer ?</span> <button type="button" class="fr-btn fr-btn--sm" data-confirmer-ligne="' + l.id + '" data-focus>Oui</button> <button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-action="annuler-confirmation">Non</button>';
      } else {
        h += '<button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-edit-line" title="Modifier la ligne « ' + esc(l.Libelle || '') + ' »" data-modifier-ligne="' + l.id + '">Modifier</button>' +
          '<button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-delete-line" title="Supprimer la ligne « ' + esc(l.Libelle || '') + ' »" data-supprimer-ligne="' + l.id + '">Supprimer</button>';
      }
      h += '</td></tr>';
    });
    return h + '</tbody></table></div></div></div></div></section>';
  }

  function formulaireLigne(b, l) {
    var id = l ? l.id : 'n', v = l || { Nature: 'Dépense', Categorie: C.categories[0], Date: aujourdhui() };
    var cats = C.categories.slice(); if (v.Categorie && cats.indexOf(v.Categorie) < 0) cats.push(v.Categorie);
    function champ(n, lib, val, aide, attrs) {
      return '<div class="fr-input-group"><label class="fr-label" for="fl-' + n + '-' + id + '">' + lib + (aide ? '<span class="fr-hint-text">' + aide + '</span>' : '') + '</label><input class="fr-input" id="fl-' + n + '-' + id + '" name="' + n + '" value="' + esc(val) + '"' + (attrs || '') + '></div>';
    }
    function mt(x) { return x === null || x === undefined || x === '' ? '' : x; }
    return '<form class="bg-formulaire" data-form="ligne" data-id="' + (l ? l.id : '') + '" data-budget="' + b.id + '"><h3 class="fr-h6">' + (l ? 'Modifier la ligne' : 'Nouvelle ligne') + '</h3>' +
      '<div class="bg-trois">' + champ('Libelle', 'Libellé', v.Libelle || '', '', ' required' + (l ? '' : ' data-focus')) +
      '<div class="fr-select-group"><label class="fr-label" for="fl-Nature-' + id + '">Nature</label><select class="fr-select" id="fl-Nature-' + id + '" name="Nature">' + K.NATURES.filter(function (n) { return n !== 'Recette' || C.recettes || v.Nature === 'Recette'; }).map(function (n) { return '<option' + (v.Nature === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>' +
      '<div class="fr-select-group"><label class="fr-label" for="fl-Categorie-' + id + '">Catégorie</label><select class="fr-select" id="fl-Categorie-' + id + '" name="Categorie">' + cats.map(function (c) { return '<option' + (v.Categorie === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="bg-trois">' + champ('Montant_prevu', optAecp() ? 'AE prévues (€)' : 'Prévu (€)', mt(v.Montant_prevu), 'Devis, estimation.', ' inputmode="decimal"') +
      champ('Montant_engage', optAecp() ? 'AE engagées (€)' : 'Engagé (€)', mt(v.Montant_engage), 'Commande, convention signée.', ' inputmode="decimal"') +
      champ('Montant_paye', optAecp() ? 'CP payés (€)' : 'Payé (€)', mt(v.Montant_paye), 'Facture réglée, somme encaissée.', ' inputmode="decimal"') + '</div>' +
      (lignePluri(b) || champLigne('CP_prevus') ? '<div class="bg-trois">' + (lignePluri(b) ? champ('Exercice', 'Exercice', v.Exercice || '', 'D\'engagement pour les AE, de paiement pour les CP.', ' type="number" min="2000" max="2100"') : '<div></div>') +
        (champLigne('CP_prevus') ? champ('CP_prevus', 'CP prévus (€)', mt(v.CP_prevus), 'Paiements attendus sur cet exercice.', ' inputmode="decimal"') : '<div></div>') + '<div></div></div>' : '') +
      '<div class="bg-trois">' + champ('Date', 'Date', dateSaisie(v.Date), '', ' type="date"') + champ('Tiers', 'Tiers', v.Tiers || '', 'Fournisseur, prestataire ou financeur.') +
      champ('Reference', 'Référence', v.Reference || '', 'Devis, bon de commande, facture.') + '</div>' +
      '<div class="fr-input-group"><label class="fr-label" for="fl-Notes-' + id + '">Notes</label><textarea class="fr-input" rows="2" id="fl-Notes-' + id + '" name="Notes">' + esc(v.Notes || '') + '</textarea></div>' +
      (l ? '<div class="fr-checkbox-group fr-checkbox-group--sm fr-mb-2w"><input type="checkbox" id="fl-Annule-' + id + '" name="Annule"' + (v.Annule ? ' checked' : '') + '><label class="fr-label" for="fl-Annule-' + id + '">Ligne annulée<span class="fr-hint-text">Gardée pour mémoire, elle ne compte plus dans les totaux.</span></label></div>' : '') +
      '<ul class="fr-btns-group fr-btns-group--inline-sm fr-btns-group--sm"><li><button type="submit" class="fr-btn">Enregistrer</button></li><li><button type="button" class="fr-btn fr-btn--secondary" data-action="annuler-ligne">Annuler</button></li></ul></form>';
  }
  function lireFormulaireLigne(f) {
    var g = function (n) { var e = f.elements[n]; return e ? e.value : ''; };
    var o = { Libelle: g('Libelle').trim(), Nature: g('Nature') || 'Dépense', Categorie: g('Categorie'), Montant_prevu: montantSaisi(g('Montant_prevu')),
      Montant_engage: montantSaisi(g('Montant_engage')), Montant_paye: montantSaisi(g('Montant_paye')), Date: saisieVersDate(g('Date')),
      Tiers: g('Tiers').trim(), Reference: g('Reference').trim(), Notes: g('Notes').trim() };
    if (f.elements.Annule) o.Annule = f.elements.Annule.checked;
    if (f.elements.Exercice) o.Exercice = num(g('Exercice')) || null;
    if (f.elements.CP_prevus) o.CP_prevus = montantSaisi(g('CP_prevus'));
    if (!DEMO) Object.keys(o).forEach(function (k) { if (!aColonne('Budget_lignes', k)) delete o[k]; });
    return o;
  }

  // --- Communication --------------------------------------------------------------

  function carteCommunication(c) {
    var h = '<article class="bg-carte"><h3 class="fr-h5 bg-carte__titre">' + esc(c.intitule || 'Budget') + '</h3>' +
      ((c.projet || c.exercice) ? '<p class="fr-text--sm bg-gris">' + esc([c.projet, c.exercice ? 'Exercice ' + c.exercice : ''].filter(Boolean).join(' · ')) + '</p>' : '') +
      '<p class="bg-carte__montant">' + euros(c.montant) + '<span class="fr-text--sm"> mobilisés</span></p>';
    if (c.taux !== null) {
      var p = Math.min(100, Math.round(100 * c.taux));
      h += '<div class="bg-jauge" aria-hidden="true"><span class="bg-jauge__paye" style="width:' + p + '%"></span></div><p class="fr-text--sm">' + pct(c.taux) + ' réalisé (' + euros(c.realise) + ')</p>';
    }
    if (c.repartition && c.repartition.length) {
      var total = c.repartition.reduce(function (s, x) { return s + x.montant; }, 0);
      h += '<h4 class="fr-text--md fr-mb-1w">Répartition prévue</h4>' + barres(c.repartition, total, 'montant');
    }
    if (c.message) h += '<p class="fr-text--sm bg-carte__message">' + esc(c.message) + '</p>';
    return h + '</article>';
  }
  function vueCommunication() {
    var bs = (data.Budgets || []).filter(K.communique).sort(function (a, b) { return (num(b.Exercice) - num(a.Exercice)) || String(a.Intitule || '').localeCompare(String(b.Intitule || ''), 'fr'); });
    var h = PUBLIC ? '' : '<div class="fr-callout fr-mb-3w"><p class="fr-callout__text">Ce que voit le public et toute personne hors de l\'équipe d\'un budget : seulement les budgets communiqués, sans le détail de leurs lignes. ' +
      'La page publique se règle dans l\'onglet Publication de l\'éditeur.</p></div>';
    if (!bs.length) return h + '<p class="bg-vide">Aucun budget communiqué pour l\'instant.</p>';
    var cartes = bs.map(function (b) { return K.communication(b, PUBLIC || !membre(b) ? null : lignesDu(b)); }).filter(Boolean);
    var total = cartes.reduce(function (s, c) { return s + (c.montant || 0); }, 0);
    h += '<p class="bg-total">' + euros(total) + ' <span class="fr-text--md">mobilisés sur ' + cartes.length + ' budget' + (cartes.length > 1 ? 's' : '') + ' communiqué' + (cartes.length > 1 ? 's' : '') + '</span></p>';
    return h + '<div class="bg-cartes">' + cartes.map(carteCommunication).join('') + '</div>';
  }

  // ---------------------------------------------------------------------------
  // Installation et mise à jour du document
  // ---------------------------------------------------------------------------

  function donnee(def) { return Object.assign({ isFormula: false }, def); }
  function schemaDoc(opt) { opt = opt || {}; return K.schema({ projet: aTable('Projets'), volet: aTable('Volets'), categories: C.categories, bop: opt.bop || optBop(), aecp: opt.aecp || optAecp(), pluri: opt.pluri || optPluri() }); }
  var CONSEIL_RENOMMER = 'Si l\'une de vos colonnes contient déjà cette information sous un autre nom (par exemple <code>Montant</code> au lieu de <code>Montant_alloue</code>), renommez-la d\'abord dans Grist avec le nom attendu : ses données seront reprises.';

  function vueInstallation() {
    var deja = aTable('Budgets') || aTable('Budget_lignes');
    return '<h1 class="fr-h3">Installer le suivi budgétaire</h1>' + blocAlerte() +
      '<p>Le widget va créer deux tables dans ce document : <code>Budgets</code> (une enveloppe : intitulé, exercice, montant alloué, équipe, niveau de communication) et <code>Budget_lignes</code> (ses dépenses et recettes, prévues, engagées puis payées).' +
      (deja ? ' La table déjà présente est gardée : le widget lui ajoute seulement les colonnes qui lui manquent, rien n\'est renommé ni supprimé.</p><p class="fr-text--sm">' + CONSEIL_RENOMMER + '</p>' : ' Les tables existantes ne sont pas modifiées.</p>') +
      (aTable('Projets') ? '<p>Ce document contient des projets' + (aTable('Volets') ? ' et leurs volets' : '') + ' (grist-projet) : chaque budget pourra y être rattaché, et leurs porteurs feront partie de son équipe.</p>' : '') +
      '<p class="fr-text--sm">À faire par un propriétaire du document. Le widget doit avoir l\'accès complet au document. Installez ensuite les règles d\'accès proposées (Réglages › Données) : sans elles, toute personne qui a accès au document lit le détail des budgets.</p>' +
      '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Niveau de gestion<span class="fr-hint-text">Modifiable ensuite dans Réglages › Dépenses. Les colonnes du budget public s\'ajoutent à la demande.</span></legend>' +
      '<div class="fr-fieldset__element"><div class="fr-radio-group"><input type="radio" id="inst-simple" name="inst-niveau" value="simple" checked><label class="fr-label" for="inst-simple">Budget simple<span class="fr-hint-text">Une enveloppe, avec ses lignes prévues, engagées et payées.</span></label></div></div>' +
      '<div class="fr-fieldset__element"><div class="fr-radio-group"><input type="radio" id="inst-public" name="inst-niveau" value="public"><label class="fr-label" for="inst-public">Budget de service public<span class="fr-hint-text">Ajoute programme et BOP, AE et CP distincts, budgets sur plusieurs exercices. Ces trois options se règlent ensuite une à une.</span></label></div></div></fieldset>' +
      '<ul class="fr-btns-group fr-btns-group--inline-md"><li><button type="button" class="fr-btn" data-installer="vide">Créer les tables</button></li>' +
      '<li><button type="button" class="fr-btn fr-btn--secondary" data-installer="exemple">Créer les tables avec un exemple fictif</button></li></ul>';
  }

  // Ce qui manque dans un document existant : tables, colonnes, et formule d'équipe à compléter quand un projet ou un volet
  // est apparu (seulement si elle est encore l'une de celles posées par l'outil : une formule retouchée à la main est gardée).
  function manques() {
    if (DEMO || PUBLIC || !meta.tables.length) return { colonnes: [], formules: [] };
    var sch = schemaDoc(), r = { colonnes: [], formules: [] };
    ['Budgets', 'Budget_lignes'].forEach(function (t) {
      if (!aTable(t)) return;
      sch[t].concat(sch.calculs[t]).forEach(function (c) { if (!aColonne(t, c[0])) r.colonnes.push({ table: t, id: c[0], def: c[1] }); });
    });
    // Projet et Volet sont ajoutés dans la même opération s'ils manquent : la formule voulue suit les tables du document.
    var acces = colonne('Budgets', 'Acces'), voulue = K.formuleAcces(aTable('Projets'), aTable('Volets'));
    if (acces && acces.formula !== voulue && K.formulesAccesConnues().indexOf(acces.formula) >= 0) r.formules.push({ table: 'Budgets', id: 'Acces', formula: voulue });
    return r;
  }
  function blocColonnesManquantes() {
    var m = manques();
    if (!m.colonnes.length && !m.formules.length) return '';
    var noms = m.colonnes.map(function (c) { return '<code>' + esc(c.table + '.' + c.id) + '</code>'; });
    return '<div class="fr-alert fr-alert--warning fr-mb-3w"><h2 class="fr-alert__title">Ce document n\'a pas tout ce dont le widget a besoin</h2>' +
      (noms.length ? '<p>Colonnes absentes : ' + noms.join(', ') + '. Sans elles, certaines informations ne s\'affichent pas et certains enregistrements échouent.</p>' : '') +
      (m.formules.length ? '<p>L\'équipe des budgets doit maintenant inclure les porteurs des projets et les responsables des volets rattachés.</p>' : '') +
      '<p class="fr-text--sm">' + CONSEIL_RENOMMER + ' Sinon, complétez le document : rien n\'est renommé ni supprimé. À faire par un propriétaire du document.</p>' +
      '<button type="button" class="fr-btn fr-btn--sm" data-action="completer">Compléter le document</button></div>';
  }
  function actionsManques() {
    var m = manques(), a = [];
    // Colonnes de saisie d'abord, puis les colonnes calculées qui s'en servent.
    m.colonnes.filter(function (c) { return !c.def.isFormula; }).concat(m.colonnes.filter(function (c) { return c.def.isFormula; })).forEach(function (c) {
      a.push(['AddColumn', c.table, c.id, c.def.isFormula ? c.def : donnee(c.def)]);
    });
    // Formule seulement : changer le libellé ferait renommer la colonne par Grist.
    m.formules.forEach(function (f) { a.push(['ModifyColumn', f.table, f.id, { formula: f.formula }]); });
    return a;
  }
  function completer() {
    var a = actionsManques();
    if (!a.length) return;
    appliquerDoc(a).then(function () {
      etat.alerte = { type: 'success', texte: 'Document complété (' + a.length + ' modification(s)). Rien n\'a été renommé ni supprimé.' };
      return charger();
    }).then(rendre).catch(function (err) {
      etat.alerte = { type: 'error', texte: 'Modification impossible : seuls les propriétaires du document peuvent ajouter des colonnes. (' + ((err && err.message) || err) + ')' };
      rendre();
    });
  }

  function installer(exemple) {
    var pub = !!document.querySelector('input[name=inst-niveau][value=public]:checked'), sch = schemaDoc({ bop: pub, aecp: pub, pluri: pub }), a = [];
    ['Budgets', 'Budget_lignes'].forEach(function (t) {
      if (!aTable(t)) a.push(['AddTable', t, sch[t].map(function (c) { return Object.assign({ id: c[0] }, donnee(c[1])); })]);
      else sch[t].forEach(function (c) { if (!aColonne(t, c[0])) a.push(['AddColumn', t, c[0], donnee(c[1])]); });
    });
    ['Budgets', 'Budget_lignes'].forEach(function (t) {
      sch.calculs[t].forEach(function (c) { if (!aColonne(t, c[0])) a.push(['AddColumn', t, c[0], c[1]]); });
    });
    var cfg = { categories: C.categories };
    if (pub) { cfg.niveau = 'public'; cfg.bop = true; cfg.aecp = true; cfg.pluri = true; }
    if (!aColonne('Budgets', NOM_COLONNE_CONFIG)) a.push(['AddColumn', 'Budgets', NOM_COLONNE_CONFIG, donnee({ type: 'Text', description: JSON.stringify(cfg) })]);
    return appliquerDoc(a).then(function () {
      if (!exemple) return null;
      return fetch('exemples/demo.json').then(function (r) { return r.json(); }).then(function (j) {
        // Exemple fictif : budgets sans projet (ceux du document ne sont pas touchés), auteur anonyme.
        var bs = j.tables.Budgets.map(function (b) { return relatives(Object.assign({}, b)); });
        var cols = { Intitule: [], Programme: [], BOP: [], Exercice: [], Pluriannuel: [], Exercice_fin: [], Montant_alloue: [], CP_alloues: [], Gestionnaires: [], Communication: [], Message_public: [], Notes: [], Cree_par: [] };
        var nomsB = sch.Budgets.map(function (c) { return c[0]; }); Object.keys(cols).forEach(function (k) { if (nomsB.indexOf(k) < 0) delete cols[k]; });
        bs.forEach(function (b) { Object.keys(cols).forEach(function (k) { cols[k].push(k === 'Cree_par' ? 'exemple@exemple.fr' : (b[k] === undefined ? null : b[k])); }); });
        return appliquerDoc([['BulkAddRecord', 'Budgets', bs.map(function () { return null; }), cols]]).then(function (res) {
          var ids = (res && res.retValues && res.retValues[0]) || [], corr = {};
          bs.forEach(function (b, i) { corr[b.id] = ids[i]; });
          var ls = j.tables.Budget_lignes.map(function (l) { return relatives(Object.assign({}, l)); });
          var lc = { Budget: [], Libelle: [], Nature: [], Categorie: [], Montant_prevu: [], Montant_engage: [], Montant_paye: [], CP_prevus: [], Exercice: [], Date: [], Tiers: [], Reference: [], Annule: [], Notes: [], Cree_par: [] };
          var nomsL = sch.Budget_lignes.map(function (c) { return c[0]; }); Object.keys(lc).forEach(function (k) { if (nomsL.indexOf(k) < 0) delete lc[k]; });
          ls.forEach(function (l) { Object.keys(lc).forEach(function (k) { lc[k].push(k === 'Budget' ? (corr[l.Budget] || 0) : k === 'Cree_par' ? 'exemple@exemple.fr' : (l[k] === undefined ? null : l[k])); }); });
          return appliquerDoc([['BulkAddRecord', 'Budget_lignes', ls.map(function () { return null; }), lc]]);
        });
      });
    }).then(function () {
      etat.alerte = { type: 'success', texte: 'Suivi budgétaire installé.' + (exemple ? ' L\'exemple fictif est chargé : supprimez ses budgets quand vous voulez.' : '') + ' Installez maintenant les règles d\'accès (Réglages › Données).' };
      return charger();
    }).then(function () {
      brouillon = null; ouvrirBrouillon(); rendre();
      if (configLab) { configLab.rafraichir('reglages'); configLab.rafraichir('depenses'); configLab.rafraichir('donnees'); }
    }).catch(function (err) {
      etat.alerte = { type: 'error', texte: 'Installation impossible : seuls les propriétaires du document peuvent créer des tables. (' + ((err && err.message) || err) + ')' };
      rendre();
    });
  }

  // ---------------------------------------------------------------------------
  // Éditeur du widget : Réglages, Données, En-tête et pied, Aperçu, Publication, Statistiques
  // ---------------------------------------------------------------------------

  var brouillon = null, configLab = null, avantApercu = null, aclDonnees = null;
  function ouvrirBrouillon() {
    if (!brouillon) brouillon = JSON.parse(JSON.stringify(reglages || {}));
    brouillon.page = brouillon.page || { marque: 'République\nfrançaise', titre: 'Budgets', pied: { accessibilite: '' } };
  }
  function lireReglagesSaisis(b) {
    var cat = document.getElementById('rg-cat'), seuil = document.getElementById('rg-seuil');
    var niv = document.querySelector('input[name=rg-niveau]:checked'); if (niv) { if (niv.value === 'public') b.niveau = 'public'; else delete b.niveau; }
    ['bop', 'aecp', 'pluri'].forEach(function (k) { var c = document.getElementById('rg-' + k); if (c) { if (c.checked) b[k] = true; else delete b[k]; } });
    ['recettes', 'repartition', 'rythme'].forEach(function (k) { var c = document.getElementById('rg-' + k); if (c) { if (c.checked) delete b[k]; else b[k] = false; } });
    delete b.lolf;
    if (cat) { var l = cat.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean); if (l.length) b.categories = l; else delete b.categories; }
    if (seuil) { var s = num(seuil.value); if (s > 0 && s <= 100) b.seuil = s; else delete b.seuil; }
    if (window.DemoLab) window.DemoLab.lire(b);
    return b;
  }
  function reglagesPropres() {
    var b = brouillon;
    return '<div class="cl-panneau"><p class="fr-text--sm">Réservé aux propriétaires du document. Enregistré dans la description de la colonne <code>' + NOM_COLONNE_CONFIG + '</code> de la table Budgets.</p>' + '<p class="fr-text--sm">Le sous-onglet Dépenses règle les catégories et l\'alerte de consommation ; Données règle les tables partagées et les règles d\'accès.</p>' +
      (window.DemoLab ? window.DemoLab.section(b.demonstration) : '') + '</div>';
  }
  function niveauRadio(v, titre, aide) {
    return '<div class="fr-fieldset__element"><div class="fr-radio-group"><input type="radio" id="rg-niveau-' + v + '" name="rg-niveau" value="' + v + '"' + ((brouillon.niveau === 'public' ? 'public' : 'simple') === v ? ' checked' : '') + '><label class="fr-label" for="rg-niveau-' + v + '">' + esc(titre) + '<span class="fr-hint-text">' + esc(aide) + '</span></label></div></div>';
  }
  function optionReglage(k, titre, aide, coche) {
    return '<div class="fr-checkbox-group fr-mb-2w"><input type="checkbox" id="rg-' + k + '"' + ((coche === undefined ? brouillon[k] === true : coche) ? ' checked' : '') + '><label class="fr-label" for="rg-' + k + '">' + esc(titre) + '<span class="fr-hint-text">' + esc(aide) + '</span></label></div>';
  }
  // Page « Comprendre » des réglages : tout le vocabulaire et un exemple chiffré, quelles que soient les options cochées.
  function comprendreComplet() {
    var cles = ['programme', 'bop', 'ae', 'cp', 'resteEngager', 'cpDisponibles', 'restePayer', 'pluriannuel'];
    return '<details class="bg-comprendre" open><summary>Comprendre le vocabulaire</summary><dl>' + cles.map(function (k) { return '<dt>' + esc(K.AIDE[k][0]) + '</dt><dd>' + esc(K.AIDE[k][1]) + '</dd>'; }).join('') + '</dl>' +
      '<p class="fr-text--sm">' + esc(K.EXEMPLE) + '</p></details>';
  }
  function reglagesDepenses() {
    var b = brouillon;
    return '<div class="cl-panneau">' +
      '<section><h2 class="fr-h5">Niveau de gestion</h2>' +
      '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Choisissez le niveau qui correspond à votre usage. Vous pouvez en changer quand vous voulez : rien n\'est supprimé.</legend>' +
      niveauRadio('simple', 'Budget simple', 'Une enveloppe, avec ses lignes prévues, engagées et payées. Vocabulaire courant.') +
      niveauRadio('public', 'Budget de service public', 'Pour une gestion en programmes, BOP, autorisations d\'engagement et crédits de paiement. Cochez ci-dessous ce dont vous avez besoin.') + '</fieldset>' +
      (b.niveau === 'public' ?
        optionReglage('bop', 'Programme et BOP', 'Ajoute le programme et le BOP (budget opérationnel de programme) à chaque budget, avec un filtre, une recherche et une synthèse par BOP.') +
        optionReglage('aecp', 'AE et CP distincts', 'Sépare les autorisations d\'engagement (AE) des crédits de paiement (CP) : CP alloués, CP prévus, reste à engager, CP disponibles et reste à payer.') +
        optionReglage('pluri', 'Budgets sur plusieurs exercices', 'Ajoute une case « Budget pluriannuel » sur chaque budget. Cochée, elle donne accès au dernier exercice, à l\'exercice de chaque ligne et à l\'échéancier.') +
        '<p class="fr-text--sm">Si une option demande des colonnes absentes du document, le widget le signale et propose de les ajouter, sans rien renommer ni supprimer.</p>' + comprendreComplet() : '') + '</section>' +
      '<section><h2 class="fr-h5">Affichage</h2>' +
      optionReglage('recettes', 'Suivre les recettes et cofinancements', 'Permet de saisir des lignes de recette (cofinancement, participation) à côté des dépenses. Décoché, seules les dépenses sont proposées ; les recettes déjà saisies restent affichées.', b.recettes !== false) +
      optionReglage('repartition', 'Montrer la répartition par catégorie', 'Affiche, sur la fiche d\'un budget, la répartition des dépenses prévues par catégorie.', b.repartition !== false) +
      optionReglage('rythme', 'Montrer le rythme de la dépense', 'Affiche, sur la fiche d\'un budget, la courbe de l\'engagé sur l\'exercice et ce que donnerait la même allure jusqu\'en décembre.', b.rythme !== false) + '</section>' +
      '<section><h2 class="fr-h5">Catégories de dépenses</h2>' +
      '<div class="fr-input-group"><label class="fr-label" for="rg-cat">Catégories<span class="fr-hint-text">Une par ligne. Elles servent à la saisie des lignes et à la répartition communiquée. Une catégorie retirée reste sur les lignes qui l\'utilisent.</span></label>' +
      '<textarea class="fr-input" rows="8" id="rg-cat">' + esc((b.categories || K.DEFAUTS.categories).join('\n')) + '</textarea></div></section>' +
      '<section><h2 class="fr-h5">Alerte de consommation</h2>' +
      '<div class="fr-input-group"><label class="fr-label" for="rg-seuil">Seuil d\'alerte (% de l\'enveloppe engagée)<span class="fr-hint-text">Au-delà, le budget est signalé. Par défaut : 90.</span></label><input class="fr-input" type="number" min="1" max="100" id="rg-seuil" value="' + esc(b.seuil || K.DEFAUTS.seuil) + '"></div></section></div>';
  }
  function colonnesBudgets() { return DEMO ? ['Intitule', 'Projet', 'Volet', 'Programme', 'BOP', 'Exercice', 'Pluriannuel', 'Exercice_fin', 'Montant_alloue', 'CP_alloues', 'Gestionnaires', 'Communication', 'Message_public', 'Notes', 'Cree_par', 'Projet_nom', 'Prevu', 'Engage', 'Paye', 'Recettes_prevues', 'Recettes_encaissees', 'Reste', 'CP_prevu', 'CP_disponible', 'Reste_a_payer', 'Acces', 'Public_montant', 'Public_realise', 'Public_repartition', NOM_COLONNE_CONFIG] : colonnesDe('Budgets').map(function (c) { return c.colId; }); }
  var PARTAGE = [['Projets', 'grist-projet (outil de référence)', 'en lecture seule : rattachement d\'un budget à un projet ; ses porteurs et le rôle Administration font partie de l\'équipe du budget'],
    ['Volets', 'grist-projet (outil de référence)', 'en lecture seule : rattachement d\'un budget à un volet ; ses responsables font partie de l\'équipe du budget']];
  function optionsDonnees() {
    return { demo: DEMO, tables: ['Budgets', 'Budget_lignes'], partage: PARTAGE, regles: K.regles(colonnesBudgets()), anciens: [], liens: [],
      noteRegles: 'Les règles s\'appuient sur la colonne calculée <code>Acces</code> de chaque budget : les adresses écrites dans « Gestionnaires », la personne qui a créé le budget, ' +
        'les porteurs et le rôle Administration du projet rattaché, les responsables du volet rattaché. Les propriétaires du document gardent tous les droits : réservez ce rôle aux personnes qui administrent le document. ' +
        'Une page publique ne lit que les budgets communiqués, par leurs colonnes publiques (montant, réalisé, répartition), jamais les lignes. Après installation, vérifiez avec <strong>Voir en tant que</strong>.' };
  }
  function rendreDonnees(zone) {
    if (!window.DonneesLab) { zone.innerHTML = ''; return; }
    if (!DEMO && !aclDonnees) DonneesLab.lire().then(function (a) { aclDonnees = a; if (configLab) configLab.rafraichir('donnees'); });
    zone.innerHTML = DonneesLab.html(aclDonnees, meta, optionsDonnees());
    if (zone.getAttribute('data-branche')) return;
    zone.setAttribute('data-branche', '1');
    zone.addEventListener('click', function (e) {
      var b = e.target.closest('[data-donnees]');
      if (!b || b.disabled || b.getAttribute('data-donnees') !== 'regles') return;
      b.disabled = true;
      DonneesLab.installerRegles(aclDonnees, meta, K.regles(colonnesBudgets()), []).then(function (n) {
        aclDonnees = null;
        if (configLab) { configLab.message('success', n + ' règle(s) d\'accès installée(s). Grist recharge le document.'); configLab.rafraichir('donnees'); }
      }).catch(function (err) {
        b.disabled = false;
        if (configLab) configLab.message('error', 'Installation refusée par Grist : seuls les propriétaires du document le peuvent. (' + ((err && err.message) || err) + ')');
      });
    });
  }
  // Vérification réelle, sans compte : ce que lit un visiteur de la page publique.
  function verifierPublic(lienDoc) {
    var c = window.GristPublic && window.GristPublic.analyserLien(lienDoc);
    if (!c) return Promise.resolve({ ok: false, texte: 'Adresse du document Grist non reconnue.' });
    function lire(t) { return fetch(c.base + '/tables/' + t + '/records', { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : { statut: r.status }; }); }
    return Promise.all([lire('Budget_lignes'), lire('Budgets')]).then(function (r) {
      if (r[1].statut) return { ok: false, texte: 'La table Budgets n\'est pas lisible publiquement (erreur ' + r[1].statut + ') : partagez le document en lecture publique (Partager › Lien public).' };
      var lignes = r[0].records || [], budgets = r[1].records || [];
      var montants = budgets.some(function (b) { return b.fields && (b.fields.Montant_alloue !== undefined && !censure(b.fields.Montant_alloue) || b.fields.Acces !== undefined && !censure(b.fields.Acces)); });
      var caches = budgets.some(function (b) { return b.fields && b.fields.Communication && !K.communique(b.fields); });
      if (lignes.length || montants || caches) return { ok: false, texte: 'Attention : un visiteur sans compte lit ' + [lignes.length ? 'le détail des lignes' : '', montants ? 'les montants détaillés ou l\'équipe' : '', caches ? 'des budgets non communiqués' : ''].filter(Boolean).join(', ') + '. Installez les règles d\'accès (Réglages › Données) avant de diffuser ce lien.' };
      return { ok: true, texte: 'Vérifié sans compte : la page publique ne lit que les ' + budgets.length + ' budget(s) communiqué(s), sans leurs lignes.' };
    }).catch(function () { return { ok: false, texte: 'Vérification impossible : document injoignable.' }; });
  }
  function monterCoque() {
    var z = document.getElementById('bg-coque');
    if (configLab || !z || !window.ConfigLab || PUBLIC) return;
    ouvrirBrouillon();
    configLab = window.ConfigLab.monter(z, {
      nom: 'Widget budget',
      vue: { libelle: 'Budgets', element: app },
      page: brouillon.page,
      ongletInitial: location.hash === '#reglages' ? 'reglages' : 'vue',
      onglets: [{ id: 'reglages', libelle: 'Général', rendre: function (zone) { zone.innerHTML = reglagesPropres(); } },
        { id: 'depenses', libelle: 'Dépenses', rendre: function (zone) { zone.innerHTML = reglagesDepenses(); } },
        { id: 'donnees', libelle: 'Données', rendre: rendreDonnees }],
      surApercu: function (ouvert) {
        if (ouvert && configLab && configLab.estModifie() && brouillon) {
          avantApercu = reglages;
          appliquerReglages(lireReglagesSaisis(JSON.parse(JSON.stringify(brouillon)))); rendre();
        } else if (!ouvert && avantApercu) { appliquerReglages(avantApercu); avantApercu = null; rendre(); }
      },
      publication: { mode: 'connecte', adresseWidget: location.href.split('#')[0].split('?')[0],
        publier: {
          lienDoc: (brouillon.publication && brouillon.publication.lienDoc) || '',
          texte: 'La page publique montre seulement la vue Communication : les budgets communiqués, avec leur montant, la part payée et, si le budget le permet, la répartition prévue par catégorie. ' +
            'Jamais le détail des lignes. Le document doit être partagé en lecture publique, et les règles d\'accès installées (Réglages › Données) : sans elles, un visiteur pourrait lire tout le budget par l\'API de Grist. Le lien est vérifié sans compte ci-dessous.',
          construire: function (l) { return window.GristPublic ? window.GristPublic.lien(location.href.split('#')[0].split('?')[0], { doc: l, table: 'Budgets' }) : null; },
          verifier: verifierPublic,
          surChangement: function (l) { brouillon.publication = { lienDoc: l }; }
        } },
      surEnregistrer: enregistrerReglages
    });
  }
  function enregistrerReglages() {
    var b = lireReglagesSaisis(brouillon);
    if (DEMO) { if (configLab) configLab.message('info', 'Mode démonstration : rien n\'est enregistré. Dans Grist, les réglages sont enregistrés dans le document.'); return; }
    var a = [];
    if (!meta.colConfig) a.push(['AddColumn', 'Budgets', NOM_COLONNE_CONFIG, donnee({ type: 'Text' })]);
    a.push(['ModifyColumn', 'Budgets', NOM_COLONNE_CONFIG, { description: JSON.stringify(b) }]);
    // Catégories proposées dans Grist : réglées, plus celles déjà utilisées (rien n'est perdu).
    var col = colonne('Budget_lignes', 'Categorie');
    if (col && b.categories) {
      var o = {}; try { o = JSON.parse(col.widgetOptions || '{}'); } catch (e) { o = {}; }
      var utilisees = (data.Budget_lignes || []).map(function (l) { return l.Categorie; }).filter(Boolean);
      o.choices = b.categories.concat(utilisees.filter(function (x, i, l) { return b.categories.indexOf(x) < 0 && l.indexOf(x) === i; }));
      a.push(['ModifyColumn', 'Budget_lignes', 'Categorie', { widgetOptions: JSON.stringify(o) }]);
    }
    appliquerDoc(a).then(function () { return charger(); }).then(function () {
      if (configLab) { configLab.enregistre(); configLab.message('success', 'Réglages enregistrés.'); }
      brouillon = null; ouvrirBrouillon(); rendre();
      if (configLab) configLab.rafraichir('reglages'); configLab.rafraichir('depenses');
    }).catch(function (err) {
      if (configLab) configLab.message('error', 'Enregistrement impossible : seuls les propriétaires du document peuvent modifier les réglages. (' + ((err && err.message) || err) + ')');
    });
  }

  // ---------------------------------------------------------------------------
  // Événements
  // ---------------------------------------------------------------------------

  document.addEventListener('click', function (e) {
    var el = e.target.closest('button');
    if (!el || !app.contains(el)) return;
    var a = el.getAttribute('data-action');
    if (el.hasAttribute('data-vue')) { etat.vue = el.getAttribute('data-vue'); etat.imp = null; etat.edition = null; etat.ligne = null; etat.confirmer = null; etat.alerte = null; rendre(); return; }
    if (el.hasAttribute('data-fiche')) { etat.vue = 'fiche'; etat.budget = num(el.getAttribute('data-fiche')); etat.imp = null; etat.edition = null; etat.ligne = null; etat.confirmer = null; etat.alerte = null; etat.filtreLignes = ''; rendre(); window.scrollTo(0, 0); return; }
    if (el.hasAttribute('data-installer')) { el.disabled = true; installer(el.getAttribute('data-installer') === 'exemple'); return; }
    if (a === 'completer') { el.disabled = true; completer(); return; }
    if (a === 'ouvrir-donnees') { if (configLab) configLab.onglet('donnees'); return; }
    if (a === 'nouveau-budget') { etat.edition = 'nouveau'; etat.alerte = null; rendre(); return; }
    if (a === 'modifier-budget') { etat.edition = etat.budget; etat.confirmer = null; rendre(); return; }
    if (a === 'annuler-edition') { etat.edition = null; rendre(); return; }
    if (a === 'reconduire-budget') { reconduire(budget(etat.budget)); return; }
    if (a === 'supprimer-budget') { etat.confirmer = { type: 'budget' }; rendre(); return; }
    if (a === 'annuler-confirmation') { etat.confirmer = null; rendre(); return; }
    if (a === 'confirmer-suppression-budget') {
      var b = budget(etat.budget), ids = lignesDu(b).map(function (l) { return l.id; }), act = [];
      if (ids.length) act.push(['BulkRemoveRecord', 'Budget_lignes', ids]);
      act.push(['RemoveRecord', 'Budgets', b.id]);
      etat.confirmer = null;
      executer(act, 'Budget supprimé.', function () { etat.vue = 'liste'; etat.budget = null; });
      return;
    }
    if (a === 'nouvelle-ligne') { etat.ligne = 'nouvelle'; etat.confirmer = null; rendre(); return; }
    if (a === 'ouvrir-import') { etat.imp = { budget: etat.budget }; etat.ligne = null; etat.alerte = null; rendre(); var ti = document.getElementById('bg-import-titre'); if (ti) ti.focus(); return; }
    if (a === 'abandonner-import') { etat.imp = null; rendre(); return; }
    if (a === 'lire-texte') { demarrerImport(document.getElementById('imp-texte').value, ''); return; }
    if (a === 'importer-lignes') { importerLignes(); return; }
    if (a === 'annuler-ligne') { etat.ligne = null; rendre(); return; }
    if (el.hasAttribute('data-modifier-ligne')) { etat.ligne = num(el.getAttribute('data-modifier-ligne')); etat.confirmer = null; rendre(); return; }
    if (el.hasAttribute('data-supprimer-ligne')) { etat.confirmer = { type: 'ligne', id: num(el.getAttribute('data-supprimer-ligne')) }; rendre(); return; }
    if (el.hasAttribute('data-confirmer-ligne')) { etat.confirmer = null; executer([['RemoveRecord', 'Budget_lignes', num(el.getAttribute('data-confirmer-ligne'))]], 'Ligne supprimée.'); return; }
  });
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!app.contains(el)) return;
    if (el.getAttribute('data-filtre') === 'recherche') {
      etat.filtres.recherche = el.value;
      var pos = el.selectionStart; rendre();
      var n = document.getElementById('bg-recherche'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { /* sans effet */ } }
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.name === 'rg-niveau' && brouillon) {
      lireReglagesSaisis(brouillon);
      if (brouillon.niveau === 'public' && !brouillon.bop && !brouillon.aecp && !brouillon.pluri) { brouillon.bop = true; brouillon.aecp = true; brouillon.pluri = true; }
      if (configLab) configLab.rafraichir('depenses');
      return;
    }
    var el = e.target;
    if (!app.contains(el)) return;
    if (el.id === 'imp-fichier') { if (el.files && el.files[0]) window.ImportLab.fichier(el.files[0], demarrerImport); return; }
    if (el.hasAttribute('data-corr')) { var kc = el.getAttribute('data-corr'); if (el.value === '') delete etat.imp.corr[kc]; else etat.imp.corr[kc] = num(el.value); rendre(); var sc = document.getElementById(el.id); if (sc) sc.focus(); return; }
    if (el.hasAttribute('data-imp-doublons')) { etat.imp.doublons = el.checked; rendre(); var sd = document.getElementById('imp-doub'); if (sd) sd.focus(); return; }
    var f = el.getAttribute('data-filtre');
    if (f && f !== 'recherche') { etat.filtres[f] = el.value; rendre(); return; }
    if (el.hasAttribute('data-filtre-lignes')) { etat.filtreLignes = el.value; rendre(); var s = document.getElementById('bg-fl'); if (s) s.focus(); return; }
    if (el.hasAttribute('data-pluriannuel')) { var g = document.getElementById(el.getAttribute('data-pluriannuel')); if (g) g.hidden = !el.checked; return; }
    if (el.hasAttribute('data-projet-volets')) { var v = document.getElementById(el.getAttribute('data-projet-volets')); if (v) v.innerHTML = optionsVolets(el.value, null); }
  });
  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, type = f.getAttribute('data-form'), id = num(f.getAttribute('data-id'));
    if (type === 'budget') {
      var o = lireFormulaireBudget(f);
      if (!o.Intitule) return;
      if (id) { executer([['UpdateRecord', 'Budgets', id, o]], 'Budget enregistré.', function () { etat.edition = null; }); return; }
      executer([['AddRecord', 'Budgets', null, o]], 'Budget créé. Ajoutez maintenant ses lignes.', function (res) {
        var nid = res && res.retValues && res.retValues[0];
        etat.edition = null;
        if (nid) { etat.vue = 'fiche'; etat.budget = nid; }
      });
      return;
    }
    if (type === 'ligne') {
      var l = lireFormulaireLigne(f);
      if (!l.Libelle) return;
      if (id) { executer([['UpdateRecord', 'Budget_lignes', id, l]], 'Ligne enregistrée.', function () { etat.ligne = null; }); return; }
      l.Budget = num(f.getAttribute('data-budget'));
      executer([['AddRecord', 'Budget_lignes', null, l]], 'Ligne ajoutée.', function () { etat.ligne = null; });
    }
  });
  // La courbe du rythme est dessinée à la largeur de la page : elle est refaite si la largeur change.
  var largeurVue = window.innerWidth, minuterieVue = null;
  window.addEventListener('resize', function () {
    if (window.innerWidth === largeurVue) return;
    largeurVue = window.innerWidth; clearTimeout(minuterieVue);
    minuterieVue = setTimeout(function () { if (document.querySelector('.bg-rythme') && !etat.imp && !etat.ligne && !etat.edition) rendre(); }, 200);
  });
  window.addEventListener('hashchange', function () { if (configLab && configLab.ongletActif() !== 'apercu') configLab.onglet(location.hash === '#reglages' ? 'reglages' : 'vue'); });

  // ---------------------------------------------------------------------------
  // Thème et démarrage
  // ---------------------------------------------------------------------------

  // Commun à tous les widgets (commun/theme.js) ; le choix est dans le pied de page.
  function appliquerTheme() { window.ThemeLab.appliquer(); }
  appliquerTheme();

  function erreur(err) {
    app.innerHTML = '<div class="fr-alert fr-alert--error"><h2 class="fr-alert__title">Chargement impossible</h2><p>' + (PUBLIC ? '' : 'Vérifiez que le widget a l\'accès « Accès complet au document ». ') + 'Détail : ' + esc((err && err.message) || err) + '</p></div>';
  }
  function rendreSiLibre() {
    var a = document.activeElement;
    if (a && app.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if (etat.edition || etat.ligne) return;
    rendre();
  }

  if (DEMO) {
    document.getElementById('bg-demo').hidden = false;
    charger().then(rendre).catch(erreur);
  } else if (PUBLIC) {
    charger().then(rendre).catch(erreur);
  } else {
    grist.ready({ requiredAccess: 'full', allowSelectBy: false });
    var attente = null;
    grist.onRecords(function () {
      clearTimeout(attente);
      attente = setTimeout(function () { charger().then(function () { appliquerTheme(); rendreSiLibre(); }).catch(erreur); }, 150);
    });
    // Premier affichage même si la table de la vue est vide ou absente.
    charger().then(rendre).catch(erreur);
  }
})();
