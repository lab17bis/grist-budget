// Actions Grist d'une installation complète avec l'exemple fictif (tables Projets et Volets comprises), et règles d'accès.
// Sortie JSON sur la sortie standard. Utilisé par tests/test_regles_grist.py.
var K = require('../js/calcul.js'), j = require('../exemples/demo.json').tables;
function donnee(d) { return Object.assign({ isFormula: false }, d); }
var an = new Date().getFullYear(), auj = Math.floor(Date.now() / 86400000) * 86400;
function rel(v) {
  if (typeof v === 'string' && /^J[+-]\d+$/.test(v)) return auj + 86400 * (+v.slice(1));
  if (v === 'A0') return an;
  if (typeof v === 'string' && /^A[+-]\d+$/.test(v)) return an + (+v.slice(1));
  return v === undefined ? null : v;
}
var s = K.schema({ projet: true, volet: true }), a = [];
a.push(['AddTable', 'Projets', [{ id: 'Titre', type: 'Text', isFormula: false }, { id: 'Visibilite', type: 'Choice', isFormula: false }, { id: 'Acces', type: 'ChoiceList', isFormula: false }, { id: 'Admins', type: 'ChoiceList', isFormula: false }]]);
a.push(['AddTable', 'Volets', [{ id: 'Nom', type: 'Text', isFormula: false }, { id: 'Projet', type: 'Ref:Projets', isFormula: false }, { id: 'Contributeurs', type: 'ChoiceList', isFormula: false }]]);
['Budgets', 'Budget_lignes'].forEach(function (t) { a.push(['AddTable', t, s[t].map(function (c) { return Object.assign({ id: c[0] }, donnee(c[1])); })]); });
['Budgets', 'Budget_lignes'].forEach(function (t) { s.calculs[t].forEach(function (c) { a.push(['AddColumn', t, c[0], c[1]]); }); });
a.push(['AddColumn', 'Budgets', 'Config_budget', donnee({ type: 'Text', description: '{}' })]);
// Équipes fictives : porteurs des projets, rôle Administration, responsable du volet 2.
var porteurs = { 1: ['camille.exemple@exemple.fr', 'dominique.exemple@exemple.fr'], 2: ['sacha.exemple@exemple.fr'], 3: ['dominique.exemple@exemple.fr'] };
a.push(['BulkAddRecord', 'Projets', j.Projets.map(function (p) { return p.id; }), { Titre: j.Projets.map(function (p) { return p.Titre; }), Visibilite: j.Projets.map(function (p) { return p.Visibilite; }),
  Acces: j.Projets.map(function (p) { return ['L'].concat(porteurs[p.id]); }), Admins: j.Projets.map(function () { return ['L', 'direction.exemple@exemple.fr']; }) }]);
a.push(['BulkAddRecord', 'Volets', j.Volets.map(function (v) { return v.id; }), { Nom: j.Volets.map(function (v) { return v.Nom; }), Projet: j.Volets.map(function (v) { return v.Projet; }),
  Contributeurs: j.Volets.map(function (v) { return v.id === 2 ? ['L', 'alex.exemple@exemple.fr'] : null; }) }]);
var bk = ['Intitule', 'Projet', 'Volet', 'Exercice', 'Montant_alloue', 'Gestionnaires', 'Communication', 'Message_public', 'Notes'], bc = {};
bk.forEach(function (k) { bc[k] = j.Budgets.map(function (b) { return rel(b[k]); }); });
bc.Cree_par = j.Budgets.map(function () { return 'exemple@exemple.fr'; });
a.push(['BulkAddRecord', 'Budgets', j.Budgets.map(function (b) { return b.id; }), bc]);
var lk = ['Budget', 'Libelle', 'Nature', 'Categorie', 'Montant_prevu', 'Montant_engage', 'Montant_paye', 'Date', 'Tiers', 'Reference', 'Notes'], lc = {};
lk.forEach(function (k) { lc[k] = j.Budget_lignes.map(function (l) { return rel(l[k]); }); });
lc.Annule = j.Budget_lignes.map(function (l) { return !!l.Annule; });
lc.Cree_par = j.Budget_lignes.map(function () { return 'exemple@exemple.fr'; });
a.push(['BulkAddRecord', 'Budget_lignes', j.Budget_lignes.map(function (l) { return l.id; }), lc]);
var cols = s.Budgets.map(function (c) { return c[0]; }).concat(s.calculs.Budgets.map(function (c) { return c[0]; })).concat(['Config_budget']);
// Attendu : calcul du widget, à comparer aux formules de Grist.
var attendu = {};
j.Budgets.forEach(function (b) {
  var ls = j.Budget_lignes.filter(function (l) { return l.Budget === b.id; }), t = K.totaux(b, ls), c = K.communication(b, ls);
  attendu[b.id] = { Prevu: t.prevu, Engage: t.engage, Paye: t.paye, Reste: t.reste, Recettes_prevues: t.recettesPrevues, Recettes_encaissees: t.recettesEncaissees,
    Public_montant: c ? c.montant : null, Public_realise: c ? c.realise : null };
});
var etats = {}; j.Budget_lignes.forEach(function (l) { etats[l.id] = K.etat(l); });
console.log(JSON.stringify({ actions: a, regles: K.regles(cols), attendu: attendu, etats: etats }));
