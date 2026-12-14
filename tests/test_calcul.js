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
console.log(ok + ' OK, ' + ko + ' échec(s)');
process.exit(ko ? 1 : 0);
