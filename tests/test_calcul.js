// Tests des calculs, du schéma et des règles : node tests/test_calcul.js
var K = require('../js/calcul.js');
var ok = 0, ko = 0;
function verifier(nom, cond) { console.log((cond ? 'OK   ' : 'ÉCHEC ') + nom); if (cond) ok++; else ko++; }

var b = { id: 1, Intitule: 'Livret', Montant_alloue: 10000, Communication: 'Montant et répartition', Exercice: 2027, Projet_nom: 'Accueil', Message_public: 'Financé par…' };
var l = [
  { Budget: 1, Nature: 'Dépense', Categorie: 'Prestations', Montant_prevu: 4000, Montant_engage: 4000, Montant_paye: 2500 },
  { Budget: 1, Nature: 'Dépense', Categorie: 'Matériel', Montant_prevu: 3000.5, Montant_engage: 1000, Montant_paye: null },
  { Budget: 1, Nature: 'Dépense', Categorie: 'Prestations', Montant_prevu: 900, Montant_engage: 900, Montant_paye: 900, Annule: true },
  { Budget: 1, Nature: 'Recette', Categorie: 'Autre', Montant_prevu: 2000, Montant_engage: 2000, Montant_paye: 1000 },
  { Budget: 1, Nature: 'Dépense', Categorie: '', Montant_prevu: '500', Montant_engage: 0, Montant_paye: 0 }
];
var t = K.totaux(b, l);
verifier('totaux : prévu, engagé, payé des dépenses non annulées', t.prevu === 7500.5 && t.engage === 5000 && t.paye === 2500);
verifier('totaux : recettes à part', t.recettesPrevues === 2000 && t.recettesEncaissees === 1000);
verifier('totaux : reste à engager et taux', t.reste === 5000 && t.taux === 0.25 && t.tauxEngage === 0.5);
verifier('totaux : pas de dépassement', !t.depassePrevu && !t.depasseEngage);
var t2 = K.totaux({ Montant_alloue: 1000 }, [{ Nature: 'Dépense', Montant_prevu: 1500, Montant_engage: 1200 }]);
verifier('totaux : dépassements repérés', t2.depassePrevu && t2.depasseEngage && t2.reste === -200);
verifier('totaux : sans enveloppe, pas de taux', K.totaux({}, l).taux === null && !K.totaux({}, l).depassePrevu);

var r = K.repartition(l, ['Matériel', 'Prestations']);
verifier('répartition : ordre des catégories réglées, sans recettes ni annulées', r.map(function (x) { return x.categorie; }).join('|') === 'Matériel|Prestations|Autre' && r[1].prevu === 4000 && r[2].prevu === 500);

var c = K.communication(b, l);
verifier('communication avec lignes : montant, réalisé, taux', c.montant === 10000 && c.realise === 2500 && c.taux === 0.25);
verifier('communication avec lignes : répartition prévue', c.repartition.length === 3 && c.repartition.filter(function (x) { return x.categorie === 'Prestations'; })[0].montant === 4000);
// Même résultat par les colonnes Public_* (page publique) que par le calcul sur les lignes.
var pub = { Intitule: 'Livret', Communication: 'Montant et répartition', Public_montant: 10000, Public_realise: 2500, Public_repartition: JSON.stringify({ Prestations: 4000, 'Matériel': 3000.5, Autre: 500 }) };
var cp = K.communication(pub, null);
verifier('communication publique : mêmes chiffres que le calcul de l\'équipe', cp.montant === c.montant && cp.realise === c.realise && cp.taux === c.taux &&
  cp.repartition.map(function (x) { return x.categorie + x.montant; }).sort().join() === c.repartition.map(function (x) { return x.categorie + x.montant; }).sort().join());
verifier('communication : montant global sans répartition', K.communication(Object.assign({}, b, { Communication: 'Montant global' }), l).repartition === null);
verifier('communication : budget non communiqué = rien', K.communication(Object.assign({}, b, { Communication: 'Non communiqué' }), l) === null && K.communication({}, null) === null);
verifier('communication publique : répartition illisible ignorée', K.communication({ Communication: 'Montant et répartition', Public_montant: 5, Public_repartition: '{x' }, null).repartition === null);

verifier('adresses : extraites, en minuscules, sans doublon', K.adresses('Camille.Exemple@exemple.fr, alex@ex.fr\nalex@ex.fr ; pas une adresse').join() === 'camille.exemple@exemple.fr,alex@ex.fr');

var s0 = K.schema({}), s1 = K.schema({ projet: true, volet: true, categories: ['A', 'B'] });
function ids(l) { return l.map(function (c) { return c[0]; }); }
verifier('schéma : Projet et Volet seulement si les tables existent', ids(s0.Budgets).indexOf('Projet') < 0 && ids(s1.Budgets).indexOf('Projet') >= 0 && ids(s1.Budgets).indexOf('Volet') >= 0 && ids(s1.calculs.Budgets).indexOf('Projet_nom') >= 0);
verifier('schéma : catégories réglées', JSON.parse(s1.Budget_lignes.filter(function (c) { return c[0] === 'Categorie'; })[0][1].widgetOptions).choices.join() === 'A,B');
verifier('schéma : colonnes calculées marquées formules, saisies non', s1.calculs.Budgets.every(function (c) { return c[1].isFormula; }) && s1.Budgets.every(function (c) { return !c[1].isFormula; }));
verifier('schéma : identifiants détachés des libellés', s1.Budgets.filter(function (c) { return c[1].label; }).every(function (c) { return c[1].untieColIdFromLabel; }));
var acc = s1.calculs.Budgets.filter(function (c) { return c[0] === 'Acces'; })[0][1].formula;
verifier('formule d\'équipe : gestionnaires, auteur, projet, volet', /Gestionnaires/.test(acc) && /Cree_par/.test(acc) && /\$Projet/.test(acc) && /\$Volet/.test(acc) && acc === K.formuleAcces(true, true));
verifier('formule d\'équipe : sans projet, ne cite pas $Projet', !/\$Projet/.test(K.formuleAcces(false, false)) && K.formulesAccesConnues().length === 4);
var rep = s1.calculs.Budgets.filter(function (c) { return c[0] === 'Public_repartition'; })[0][1].formula;
verifier('formule publique : répartition seulement si « Montant et répartition », sans recettes ni annulées', /Montant et répartition/.test(rep) && /Recette/.test(rep) && /Annule/.test(rep));

var cols = ids(s1.Budgets).concat(ids(s1.calculs.Budgets)).concat(['Config_budget']);
var sens = K.colonnesSensibles(cols);
verifier('colonnes sensibles : montants, équipe, notes, auteur', ['Montant_alloue', 'Gestionnaires', 'Notes', 'Cree_par', 'Prevu', 'Engage', 'Paye', 'Reste', 'Acces', 'Recettes_prevues'].every(function (x) { return sens.indexOf(x) >= 0; }));
verifier('colonnes sensibles : jamais les colonnes publiques', K.COLONNES_PUBLIQUES.every(function (x) { return sens.indexOf(x) < 0; }));
var rg = K.regles(cols);
verifier('règles : format commun (table, cols, formule, droits, memo, effet)', rg.every(function (x) { return x.table && x.cols && x.formule && /^[-+][CRUDS]+$/.test(x.droits) && x.memo && x.effet; }));
verifier('règles : lignes réservées à l\'équipe, propriétaires exceptés', rg.some(function (x) { return x.table === 'Budget_lignes' && x.cols === '*' && /R/.test(x.droits) && /user\.Access != OWNER/.test(x.formule) && /rec\.Acces/.test(x.formule); }));
verifier('règles : budget non communiqué masqué', rg.some(function (x) { return x.table === 'Budgets' && x.cols === '*' && x.droits === '-R' && /Communication not in/.test(x.formule); }));
verifier('règles : colonnes sensibles masquées hors équipe', rg.some(function (x) { return x.table === 'Budgets' && x.cols !== '*' && x.droits === '-R' && x.cols.split(',').indexOf('Montant_alloue') >= 0; }));
verifier('règles : écriture vérifiée sur la ligne créée (newRec)', rg.filter(function (x) { return /newRec\.Acces/.test(x.formule) && /C/.test(x.droits); }).length === 2);

verifier('état : payé en partie, payé, engagé, prévu, recettes, annulé', K.etat({ Montant_prevu: 6500, Montant_engage: 6500, Montant_paye: 3000 }) === 'Payé en partie' &&
  K.etat({ Montant_engage: 100, Montant_paye: 100 }) === 'Payé' && K.etat({ Montant_prevu: 100, Montant_paye: 120 }) === 'Payé' && K.etat({ Montant_engage: 5 }) === 'Engagé' &&
  K.etat({}) === 'Prévu' && K.etat({ Nature: 'Recette', Montant_engage: 10, Montant_paye: 5 }) === 'Encaissé en partie' && K.etat({ Nature: 'Recette' }) === 'Attendu' && K.etat({ Annule: true, Montant_paye: 3 }) === 'Annulé');
verifier('règles : autorisations seulement après tous les refus de chaque table', ['Budgets', 'Budget_lignes'].every(function (t) {
  var l = rg.filter(function (x) { return x.table === t && x.cols === '*'; }), premier = l.findIndex(function (x) { return x.droits[0] === '+'; });
  return premier > 0 && l.slice(premier).every(function (x) { return x.droits[0] === '+'; }); }));
// --- Budget de l'État : AE, CP, BOP, pluriannualité ---
var bp = { id: 9, Intitule: 'Rénovation', Programme: '999 – Exemple', BOP: '999-01', Exercice: 2026, Pluriannuel: true, Exercice_fin: 2028, Montant_alloue: 90000, CP_alloues: 30000 };
var lp = [
  { Nature: 'Dépense', Exercice: 2026, Montant_prevu: 90000, Montant_engage: 90000, Montant_paye: 20000, CP_prevus: 25000 },
  { Nature: 'Dépense', Exercice: 2027, Montant_prevu: 0, Montant_engage: 0, Montant_paye: 0, CP_prevus: 40000 },
  { Nature: 'Dépense', Exercice: 2028, CP_prevus: 25000 },
  { Nature: 'Dépense', Exercice: 2027, Montant_engage: 500, CP_prevus: 500, Annule: true },
  { Nature: 'Recette', Exercice: 2026, Montant_paye: 7000 }
];
var tp = K.totaux(bp, lp);
verifier('AE/CP : reste à engager (AE), CP disponibles, reste à payer', tp.reste === 0 && tp.cpAlloues === 30000 && tp.disponibleCp === 10000 && tp.restePayer === 70000);
verifier('AE/CP : CP prévus et alertes (CP prévus > CP alloués, reste à payer non couvert)', tp.cpPrevus === 90000 && tp.depasseCpPrevus && tp.nonCouvert && !tp.depasseCp);
verifier('AE/CP : CP non renseignés = AE (budget annuel simple)', K.totaux({ Montant_alloue: 1000 }, [{ Nature: 'Dépense', Montant_engage: 400, Montant_paye: 100 }]).cpAlloues === 1000 &&
  K.totaux({ Montant_alloue: 1000, CP_alloues: 0 }, []).cpAlloues === 1000 && !K.totaux({ Montant_alloue: 1000 }, [{ Nature: 'Dépense', Montant_engage: 400, Montant_paye: 100 }]).nonCouvert);
verifier('AE/CP : CP payés au-delà des CP alloués', K.totaux({ Montant_alloue: 1000, CP_alloues: 100 }, [{ Nature: 'Dépense', Montant_paye: 150 }]).depasseCp);
verifier('pluriannuel : exercices et indicateur', K.pluriannuel(bp) && !K.pluriannuel({ Exercice: 2026 }) && !K.pluriannuel({ Exercice: 2026, Exercice_fin: 2028 }) && K.exercicesDe(bp) === '2026–2028' && K.exercicesDe({ Exercice: 2026 }) === '2026' && K.exercicesDe({}) === '');
var ec = K.echeancier(lp.concat([{ Nature: 'Dépense', Montant_engage: 10, CP_prevus: 5 }]));
verifier('échéancier : par exercice, sans annulées ni recettes, sans exercice en dernier', ec.map(function (x) { return x.exercice; }).join() === '2026,2027,2028,' && ec[0].engage === 90000 && ec[0].paye === 20000 && ec[1].cpPrevus === 40000 && ec[3].engage === 10);
var pb = K.parBop([bp, { id: 10, BOP: '999-01', Montant_alloue: 1000 }, { id: 11, BOP: '999-02', Montant_alloue: 500, CP_alloues: 400 }, { id: 12, Montant_alloue: 5 }], function (b) { return b.id === 9 ? lp : []; });
verifier('synthèse par BOP : regroupée, triée, sans BOP en dernier', pb.map(function (x) { return x.bop; }).join('|') === '999-01|999-02|' && pb[0].budgets === 2 && pb[0].alloue === 91000 && pb[0].programme === '999 – Exemple' && pb[0].reste === 1000 && pb[1].cpAlloues === 400);
var sb = K.schema({ bop: true, aecp: true, pluri: true }); var cb = sb.Budgets.map(function (c) { return c[0]; }), cl = sb.Budget_lignes.map(function (c) { return c[0]; });
verifier('schéma : colonnes Budget de l\'État', ['Programme', 'BOP', 'Pluriannuel', 'Exercice_fin', 'CP_alloues'].every(function (c) { return cb.indexOf(c) >= 0; }) && ['CP_prevus', 'Exercice'].every(function (c) { return cl.indexOf(c) >= 0; }) &&
  ['CP_prevu', 'CP_disponible', 'Reste_a_payer'].every(function (c) { return sb.calculs.Budgets.some(function (x) { return x[0] === c; }); }));
verifier('schéma : sans option, aucune colonne du budget public', (function () { var n = K.schema({}); var t = n.Budgets.map(function (c) { return c[0]; }).concat(n.Budget_lignes.map(function (c) { return c[0]; }), n.calculs.Budgets.map(function (c) { return c[0]; })); return ['Programme', 'BOP', 'Pluriannuel', 'Exercice_fin', 'CP_alloues', 'CP_prevus', 'CP_prevu', 'CP_disponible', 'Reste_a_payer'].every(function (c) { return t.indexOf(c) < 0; }) && n.Budget_lignes.every(function (c) { return c[0] !== 'Exercice'; }); })());
verifier('schéma : chaque option ajoute ses colonnes seulement', (function () { var a = K.schema({ bop: true }), c = K.schema({ aecp: true }), d = K.schema({ pluri: true }); var f = function (x) { return x.Budgets.concat(x.Budget_lignes, x.calculs.Budgets).map(function (y) { return y[0]; }); }; return f(a).indexOf('BOP') >= 0 && f(a).indexOf('CP_alloues') < 0 && f(c).indexOf('CP_alloues') >= 0 && f(c).indexOf('BOP') < 0 && f(d).indexOf('Pluriannuel') >= 0 && f(d).indexOf('Exercice_fin') >= 0 && f(d).indexOf('CP_prevus') < 0; })());
verifier('règles : les colonnes Budget de l\'État sont masquées hors équipe', K.colonnesSensibles(['Programme', 'BOP', 'Exercice_fin', 'CP_alloues', 'CP_disponible', 'Reste_a_payer', 'Intitule']).join() === 'Programme,BOP,Exercice_fin,CP_alloues,CP_disponible,Reste_a_payer');
// Rythme de la dépense
var J = function (a, m, j) { return Date.UTC(a, m - 1, j) / 1000; };
var br = { Montant_alloue: 12000, Exercice: 2026 };
var lr = [{ Montant_engage: 3000, Date: J(2026, 2, 10) }, { Montant_engage: 3000, Date: J(2026, 5, 4) }, { Montant_engage: 900, Date: J(2026, 5, 4), Annule: true }, { Nature: 'Recette', Montant_engage: 5000, Date: J(2026, 1, 4) }, { Montant_prevu: 800, Date: J(2026, 6, 1) }];
var r = K.rythme(br, lr, J(2026, 7, 2) + 43200);
verifier('rythme : engagé cumulé des dépenses non annulées', r.engage === 6000 && r.points.length === 7 && r.points[0].engage === 0 && r.points[1].engage === 3000 && r.points[4].engage === 6000);
verifier('rythme : la moitié de l\'année, la moitié de l\'enveloppe : juste', Math.abs(r.projete - 12000) < 60 && r.avis === 'juste');
verifier('rythme : reste sans emploi et dépassement', K.rythme(br, lr, J(2026, 10, 1)).avis === 'reste' && K.rythme(br, lr, J(2026, 4, 1)).avis === 'depasse');
verifier('rythme : pas de projection en début d\'année, ni sur un exercice clos', K.rythme(br, lr, J(2026, 2, 12)).projete === null && K.rythme(br, lr, J(2027, 3, 1)).projete === null && K.rythme(br, lr, J(2027, 3, 1)).clos);
verifier('rythme : rien sans enveloppe, sans exercice, à venir, pluriannuel ou avec une seule ligne', [K.rythme({ Exercice: 2026 }, lr, J(2026, 7, 1)), K.rythme({ Montant_alloue: 5 }, lr, J(2026, 7, 1)), K.rythme(br, lr, J(2025, 7, 1)), K.rythme(Object.assign({ Pluriannuel: true, Exercice_fin: 2028 }, br), lr, J(2026, 7, 1)), K.rythme(br, lr.slice(0, 1), J(2026, 7, 1))].every(function (x) { return x === null; }));
verifier('rythme : un engagement sans date est compté et signalé', K.rythme(br, lr.concat([{ Montant_engage: 1000 }]), J(2026, 7, 1)).sansDate === 1000);
// Lecture d'un fichier CSV
var I = require('../commun/importer.js');
verifier('import : montants français et anglais', [['1 200,50 €', 1200.5], ['1.200,50', 1200.5], ['1200.5', 1200.5], ['1,234.56', 1234.56], ['12 345', 12345], ['-5,2', -5.2]].every(function (x) { return I.montant(x[0]) === x[1]; }) && I.montant('') === null);
verifier('import : montant douteux signalé, pas deviné', ['4 50,00', 'abc', '1.500', '1,500', '12 €/mois'].every(function (x) { return I.montant(x) !== null && isNaN(I.montant(x)); }));
verifier('import : dates', I.date('31/12/2026') === J(2026, 12, 31) && I.date('2026-12-31') === J(2026, 12, 31) && I.date('') === null && isNaN(I.date('31/02/2026')) && isNaN(I.date('mars')));
var f = I.lire('\ufeffObjet;Montant\r\n"Livret ; guide";12\r\n;\r\n"Dit ""oui""";3');
verifier('import : séparateur, guillemets, lignes vides', f.entetes.join('|') === 'Objet|Montant' && f.lignes.length === 2 && f.lignes[0][0] === 'Livret ; guide' && f.lignes[1][0] === 'Dit "oui"');
console.log(ok + ' OK, ' + ko + ' échec(s)');
process.exit(ko ? 1 : 0);
