"""Règles d'accès éprouvées dans un vrai Grist, avec plusieurs comptes et un visiteur sans compte.

Test optionnel : il faut un serveur grist-core qui fait confiance à un en-tête d'identité, par exemple
  GRIST_FORWARD_AUTH_HEADER=X-User GRIST_IN_SERVICE=true GRIST_SINGLE_ORG=docs PORT=8484 (grist-core compilé).
Lancer : GRIST_URL=http://localhost:8484 python3 tests/test_regles_grist.py
Sans GRIST_URL joignable, le test s'arrête sans échec. Il crée un document jetable, avec les données fictives de l'exemple."""
import os, sys, json, subprocess, urllib.request, urllib.error
GRIST = os.environ.get('GRIST_URL', 'http://localhost:8484').rstrip('/')
ICI = os.path.dirname(os.path.abspath(__file__))
PROPRIO = 'proprietaire@exemple.fr'
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)

def api(methode, chemin, corps=None, qui=PROPRIO):
    h = {'Content-Type': 'application/json'}
    if qui: h['X-User'] = qui
    r = urllib.request.Request(GRIST + chemin, data=json.dumps(corps).encode() if corps is not None else None, headers=h, method=methode)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: return x.status, json.loads(x.read() or b'null')
    except urllib.error.HTTPError as e:
        return e.code, (e.read() or b'')[:300].decode('utf-8', 'replace')

try: urllib.request.urlopen(GRIST + '/status', timeout=5)
except Exception:
    print('Aucun serveur Grist joignable sur ' + GRIST + ' : test ignoré.'); sys.exit(0)

P = json.loads(subprocess.check_output(['node', os.path.join(ICI, 'actions-installation.js')]))
_, orgs = api('GET', '/api/orgs')
org = orgs[0]['id']
_, ws = api('GET', f'/api/orgs/{org}/workspaces')
wid = ws[0]['id'] if ws else api('POST', f'/api/orgs/{org}/workspaces', {'name': 'Tests'})[1]
for REFUS in (False, True):
    print('--- Document ' + ('qui refuse tout par défaut (grist-projet)' if REFUS else 'sans autre règle'))
    _, doc = api('POST', f'/api/workspaces/{wid}/docs', {'name': 'Test grist-budget (jetable)'})
    D = f'/api/docs/{doc}'
    s, r = api('POST', D + '/apply', P['actions'])
    verifier('installation acceptée par Grist (tables, formules, exemple)', s == 200)
    if REFUS:
        s, _ = api('POST', D + '/apply', [['AddRecord', '_grist_ACLResources', -1, {'tableId': '*', 'colIds': '*'}],
            ['BulkAddRecord', '_grist_ACLRules', [None, None], {'resource': [-1, -1], 'aclFormula': ['user.Access in [OWNER]', 'True'], 'permissionsText': ['+CRUDS', '-CRUDS'],
                'rulePos': [100, 101], 'memo': ['Administrateur : tout', 'Par défaut : rien'], 'userAttributes': ['', '']}]])
        verifier('refus par défaut posé (comme grist-projet)', s == 200)

    # Formules de Grist = calcul du widget
    _, bs = api('GET', D + '/tables/Budgets/records')
    _, ls = api('GET', D + '/tables/Budget_lignes/records')
    ecarts = [f"{b['id']}.{k}" for b in bs['records'] for k, v in P['attendu'][str(b['id'])].items() if b['fields'].get(k) != v]
    verifier('totaux et colonnes publiques : Grist = widget', not ecarts)
    if ecarts: print(ecarts)
    verifier('états des lignes : Grist = widget', all(l['fields']['Etat'] == P['etats'][str(l['id'])] for l in ls['records']))
    verifier('aucune formule en erreur', '"E"' not in json.dumps(bs) + json.dumps(ls))
    b1 = [b for b in bs['records'] if b['id'] == 1][0]['fields']
    verifier('équipe : gestionnaire, auteur, porteurs, rôle Administration, responsable du volet', set(b1['Acces'][1:]) == {'camille.exemple@exemple.fr', 'dominique.exemple@exemple.fr', 'direction.exemple@exemple.fr', 'alex.exemple@exemple.fr', 'exemple@exemple.fr'})

    # Règles proposées, posées comme le fait la rubrique Données
    regles = P['regles']
    cles = []
    for x in regles:
        k = (x['table'], x['cols'])
        if k not in cles: cles.append(k)
    s, r = api('POST', D + '/apply', [
        ['BulkAddRecord', '_grist_ACLResources', [-(i + 1) for i in range(len(cles))], {'tableId': [k[0] for k in cles], 'colIds': [k[1] for k in cles]}],
        ['BulkAddRecord', '_grist_ACLRules', [None] * len(regles), {'resource': [-(cles.index((x['table'], x['cols'])) + 1) for x in regles],
            'aclFormula': [x['formule'] for x in regles], 'permissionsText': [x['droits'] for x in regles], 'rulePos': [i + 1 for i in range(len(regles))],
            'memo': [x['memo'] for x in regles], 'userAttributes': [''] * len(regles)}]])
    verifier('règles acceptées par Grist', s == 200)
    s, r = api('PATCH', D + '/access', {'delta': {'users': {'sacha.exemple@exemple.fr': 'editors', 'alex.exemple@exemple.fr': 'editors', 'camille.exemple@exemple.fr': 'editors',
        'lecteur.exemple@exemple.fr': 'viewers', 'everyone@getgrist.com': 'viewers'}}})
    verifier('partage : éditeurs, lecteur, public', s == 200)

    def lire(t, qui):
        s, r = api('GET', D + f'/tables/{t}/records', qui=qui)
        return r['records'] if s == 200 else []
    SENSIBLES = ['Montant_alloue', 'Gestionnaires', 'Notes', 'Cree_par', 'Acces', 'Prevu', 'Engage', 'Paye', 'Reste']
    def montre_sensible(r): return any(k in r['fields'] and r['fields'][k] is not None and r['fields'][k] != ['C'] and not (isinstance(r['fields'][k], list) and r['fields'][k][:1] == ['C']) for k in SENSIBLES)

    for qui, nom in [(None, 'visiteur sans compte'), ('lecteur.exemple@exemple.fr', 'lecteur hors équipe')]:
        bsv = lire('Budgets', qui)
        verifier(f'{nom} : seulement les budgets communiqués (1, 2, 5)', sorted(b['id'] for b in bsv) == [1, 2, 5])
        verifier(f'{nom} : aucun montant détaillé, équipe ni note', not any(montre_sensible(b) for b in bsv))
        verifier(f'{nom} : colonnes publiques lisibles', all(b['fields'].get('Public_montant') for b in bsv) and json.loads([b for b in bsv if b['id'] == 1][0]['fields']['Public_repartition'])['Prestations'] == 6300)
        verifier(f'{nom} : aucune ligne', lire('Budget_lignes', qui) == [])

    sacha = 'sacha.exemple@exemple.fr'
    bs_s = lire('Budgets', sacha); ls_s = lire('Budget_lignes', sacha)
    verifier('porteur du projet 2 : son budget en entier, les autres communiqués seulement', sorted(b['id'] for b in bs_s) == [1, 2, 4, 5] and
        [b for b in bs_s if b['id'] == 4][0]['fields'].get('Montant_alloue') == 8000 and not montre_sensible([b for b in bs_s if b['id'] == 1][0]))
    verifier('porteur du projet 2 : seulement les lignes de son budget', sorted(l['id'] for l in ls_s) == [13, 14])
    alex = 'alex.exemple@exemple.fr'
    verifier('responsable du volet 2 et gestionnaire du budget 2 : leurs lignes', sorted({l['fields']['Budget'] for l in lire('Budget_lignes', alex)}) == [1, 2, 5])

    s, _ = api('POST', D + '/tables/Budget_lignes/records', {'records': [{'fields': {'Budget': 1, 'Libelle': 'intrusion', 'Montant_prevu': 1}}]}, qui=sacha)
    verifier('écriture refusée dans le budget d\'une autre équipe', s >= 400)
    s, _ = api('POST', D + '/tables/Budget_lignes/records', {'records': [{'fields': {'Budget': 4, 'Libelle': 'Hébergement', 'Montant_prevu': 300}}]}, qui=sacha)
    verifier('écriture acceptée dans son budget', s == 200)
    s, _ = api('PATCH', D + '/tables/Budget_lignes/records', {'records': [{'id': 13, 'fields': {'Budget': 1}}]}, qui=sacha)
    verifier('déplacer une ligne vers un autre budget : refusé', s >= 400)
    s, _ = api('PATCH', D + '/tables/Budgets/records', {'records': [{'id': 1, 'fields': {'Intitule': 'modifié'}}]}, qui=sacha)
    verifier('modifier le budget d\'une autre équipe : refusé', s >= 400)
    s, _ = api('PATCH', D + '/tables/Budgets/records', {'records': [{'id': 4, 'fields': {'Notes': 'Relance du prestataire.'}}]}, qui=sacha)
    verifier('modifier son budget : accepté', s == 200)
    s, r = api('POST', D + '/tables/Budgets/records', {'records': [{'fields': {'Intitule': 'Nouveau budget de Sacha', 'Montant_alloue': 1000, 'Communication': 'Non communiqué'}}]}, qui=sacha)
    nid = r['records'][0]['id'] if s == 200 else None
    verifier('créer un budget : l\'auteur en fait partie d\'office', nid and any(b['id'] == nid and b['fields'].get('Montant_alloue') == 1000 for b in lire('Budgets', sacha)))
    verifier('budget créé, non communiqué : invisible hors de son équipe', nid and all(b['id'] != nid for b in lire('Budgets', alex)))
    s, _ = api('POST', D + '/tables/Budgets/records', {'records': [{'fields': {'Intitule': 'lecteur'}}]}, qui='lecteur.exemple@exemple.fr')
    verifier('lecteur : création refusée', s >= 400)
    # Projet restreint : son nom disparaît de la communication
    api('PATCH', D + '/tables/Projets/records', {'records': [{'id': 1, 'fields': {'Visibilite': 'Restreint'}}]})
    verifier('projet restreint : nom absent de la communication publique', all(b['fields'].get('Projet_nom') == '' for b in lire('Budgets', None)))
    # Propriétaire : tout
    verifier('propriétaire : tout lisible', len(lire('Budgets', PROPRIO)) == 6 and len(lire('Budget_lignes', PROPRIO)) == 17)

    if not os.environ.get('GARDER'): api('DELETE', D)
    else: print('DOC', doc)
print(f'{ok} OK, {ko} échec(s)'); sys.exit(1 if ko else 0)
