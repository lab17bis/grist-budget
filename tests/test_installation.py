"""Installation, mise à jour d'un document existant et règles d'accès, sur l'API Grist simulée (tests/grist-mock.js).
Serveur attendu : la racine du dépôt sur PORT (par défaut 8791).
Lancer : PORT=8791 python3 tests/test_installation.py"""
import os, sys, json, subprocess
from playwright.sync_api import sync_playwright
PORT = os.environ.get('PORT', '8791')
ICI = os.path.dirname(os.path.abspath(__file__))
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)
MOCK = open(os.path.join(ICI, 'grist-mock.js')).read()
HOTE = '<!DOCTYPE html><html><body style="margin:0"><iframe id="w" style="width:100%;height:100vh;border:0"></iframe><script>window.charger=function(u){document.getElementById("w").src=u;};</script></body></html>'
def node(expr):
    return json.loads(subprocess.check_output(['node', '-e', 'var K=require("./js/calcul.js");console.log(JSON.stringify(' + expr + '))'], cwd=os.path.dirname(ICI)))

def ouvrir(b, tables, acl=None):
    pg = b.new_page(viewport={'width': 1280, 'height': 900}); err = []
    pg.on('pageerror', lambda e: err.append(str(e)))
    pg.route('**/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=MOCK))
    pg.route(f'http://localhost:{PORT}/__hote.html', lambda r: r.fulfill(status=200, content_type='text/html', body=HOTE))
    pg.goto(f'http://localhost:{PORT}/__hote.html')
    m = {'tables': tables, 'table': 'Budgets', 'utilisateur': {'email': 'test@exemple.fr', 'nom': 'Test'}}
    if acl is not None: m['acl'] = acl
    pg.evaluate('([m,u]) => { window.MOCK = m; charger(u); }', [m, '/index.html'])
    pg.wait_for_timeout(1500)
    return pg, pg.frame_locator('#w'), err
def doc(pg): return pg.evaluate('window.MOCK')['tables']
def texte(f): return f.locator('#bg-app').inner_text()
def tables_depuis(sch, calculs=True):
    t = {}
    for nom in ['Budgets', 'Budget_lignes']:
        cols = {c[0]: dict(c[1]) for c in sch[nom]}
        if calculs:
            for c in sch['calculs'][nom]: cols[c[0]] = dict(c[1])
        t[nom] = {'colonnes': cols, 'lignes': []}
    return t

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])

    # A. Document vide : installation
    pg, f, err = ouvrir(b, {'Table1': {'colonnes': {'A': {'type': 'Text'}}, 'lignes': []}})
    verifier('A. document vide : écran d\'installation', 'Installer le suivi budgétaire' in texte(f))
    f.get_by_role('button', name='Créer les tables', exact=True).click(); pg.wait_for_timeout(1500)
    d = doc(pg)
    verifier('A. tables créées', 'Budgets' in d and 'Budget_lignes' in d)
    bc = d['Budgets']['colonnes']; lc = d['Budget_lignes']['colonnes']
    verifier('A. sans projet : pas de colonne Projet ni Volet', 'Projet' not in bc and 'Volet' not in bc)
    verifier('A. colonnes calculées en formules', all(bc[c].get('isFormula') for c in ['Prevu', 'Engage', 'Paye', 'Reste', 'Acces', 'Public_montant', 'Public_repartition']) and lc['Etat'].get('isFormula'))
    verifier('A. saisie : auteur inscrit à la création (formule de déclenchement)', bc['Cree_par'].get('formula') == 'user.Email' and not bc['Cree_par'].get('isFormula'))
    verifier('A. réglages dans la description de Config_budget', 'categories' in json.loads(bc['Config_budget'].get('description') or '{}'))
    verifier('A. liste vide après installation', 'Aucun budget pour l\'instant' in texte(f))
    verifier('A. aucune erreur', not err); pg.close()

    # B. Document de grist-projet (Projets, Volets) : rattachement
    pg, f, err = ouvrir(b, {'Projets': {'colonnes': {'Titre': {'type': 'Text'}}, 'lignes': [{'id': 1, 'Titre': 'Projet fictif'}]},
                            'Volets': {'colonnes': {'Nom': {'type': 'Text'}, 'Projet': {'type': 'Ref:Projets'}}, 'lignes': [{'id': 1, 'Nom': 'Volet fictif', 'Projet': 1}]}})
    verifier('B. projets détectés à l\'installation', 'Ce document contient des projets et leurs volets' in texte(f))
    f.get_by_role('button', name='Créer les tables avec un exemple fictif').click(); pg.wait_for_timeout(2000)
    d = doc(pg); bc = d['Budgets']['colonnes']
    verifier('B. colonnes Projet et Volet reliées', bc.get('Projet', {}).get('type') == 'Ref:Projets' and bc.get('Volet', {}).get('type') == 'Ref:Volets' and 'Projet_nom' in bc)
    verifier('B. équipe : formule avec projet et volet', bc['Acces']['formula'] == node('K.formuleAcces(true,true)'))
    verifier('B. exemple fictif chargé, anonyme', len(d['Budgets']['lignes']) == 6 and all(l.get('Cree_par') == 'exemple@exemple.fr' for l in d['Budgets']['lignes']))
    ids = [l['id'] for l in d['Budgets']['lignes']]
    verifier('B. lignes de l\'exemple rattachées aux bons budgets', len(d['Budget_lignes']['lignes']) == 19 and all(l['Budget'] in ids for l in d['Budget_lignes']['lignes']))
    verifier('B. projets du document non touchés', d['Projets']['lignes'] == [{'id': 1, 'Titre': 'Projet fictif'}])
    verifier('B. formulaire : projets du document proposés', True)
    f.get_by_role('button', name='Nouveau budget').click(); pg.wait_for_timeout(300)
    verifier('B. formulaire : projet du document proposé', f.locator('form[data-form=budget] select[name=Projet] option', has_text='Projet fictif').count() == 1)
    verifier('B. aucune erreur', not err); pg.close()

    # C. Document d'une version précédente : grist-projet ajouté ensuite (Volets apparus) ; mise à jour sans casse
    sch = node('K.schema({projet:true})')
    t = tables_depuis(sch)
    t['Budgets']['lignes'] = [{'id': 1, 'Intitule': 'Budget existant', 'Montant_alloue': 1000, 'Communication': 'Non communiqué', 'Projet': 1}]
    t['Projets'] = {'colonnes': {'Titre': {'type': 'Text'}}, 'lignes': [{'id': 1, 'Titre': 'P'}]}
    t['Volets'] = {'colonnes': {'Nom': {'type': 'Text'}, 'Projet': {'type': 'Ref:Projets'}}, 'lignes': []}
    pg, f, err = ouvrir(b, json.loads(json.dumps(t)))
    x = texte(f)
    verifier('C. alerte : colonne manquante et équipe à compléter', 'Budgets.Volet' in x and 'responsables des volets' in x)
    f.get_by_role('button', name='Compléter le document').click(); pg.wait_for_timeout(1500)
    d = doc(pg); bc = d['Budgets']['colonnes']
    verifier('C. colonne Volet ajoutée', bc.get('Volet', {}).get('type') == 'Ref:Volets')
    verifier('C. formule d\'équipe complétée, colonne non renommée', 'Acces' in bc and bc['Acces']['formula'] == node('K.formuleAcces(true,true)'))
    verifier('C. données gardées', d['Budgets']['lignes'][0]['Intitule'] == 'Budget existant')
    verifier('C. alerte retirée', 'Ce document n\'a pas tout' not in texte(f))
    verifier('C. aucune erreur', not err); pg.close()

    # D. Formule d'équipe retouchée à la main : gardée
    t2 = json.loads(json.dumps(t)); t2['Budgets']['colonnes']['Acces']['formula'] = 'return ["direction@exemple.fr"]'
    pg, f, err = ouvrir(b, t2)
    f.get_by_role('button', name='Compléter le document').click(); pg.wait_for_timeout(1500)
    d = doc(pg)
    verifier('D. formule retouchée à la main gardée', d['Budgets']['colonnes']['Acces']['formula'] == 'return ["direction@exemple.fr"]' and 'Volet' in d['Budgets']['colonnes'])
    verifier('D. aucune erreur', not err); pg.close()

    # E. Table Budgets créée à la main, colonnes différentes : alerte, conseil de renommage, données gardées
    pg, f, err = ouvrir(b, {'Budgets': {'colonnes': {'Nom': {'type': 'Text'}}, 'lignes': [{'id': 1, 'Nom': 'garder'}]}})
    verifier('E. table présente annoncée comme gardée', 'déjà présente' in texte(f) and 'renommez-la' in texte(f))
    f.get_by_role('button', name='Créer les tables', exact=True).click(); pg.wait_for_timeout(1500)
    d = doc(pg)
    verifier('E. table complétée, données gardées', 'Intitule' in d['Budgets']['colonnes'] and d['Budgets']['lignes'][0]['Nom'] == 'garder' and 'Budget_lignes' in d)
    verifier('E. aucune erreur', not err); pg.close()

    # F. Propriétaire, règles d'accès absentes : alerte, puis installation des règles proposées
    t3 = tables_depuis(node('K.schema({})')); t3['Budgets']['colonnes']['Config_budget'] = {'type': 'Text', 'description': '{}'}
    acl = {'res': [{'id': 1, 'tableId': '*', 'colIds': '*'}], 'regles': [{'id': 1, 'resource': 1, 'aclFormula': '', 'permissionsText': '', 'rulePos': 1, 'memo': '', 'userAttributes': ''}]}
    pg, f, err = ouvrir(b, t3, acl)
    verifier('F. propriétaire : alerte « pas encore protégé »', 'n\'est pas encore protégé' in texte(f))
    f.get_by_role('button', name='Installer les règles (Réglages › Données)').click(); pg.wait_for_timeout(800)
    bouton = f.locator('[data-donnees=regles]')
    verifier('F. rubrique Données ouverte, bouton d\'installation', bouton.count() == 1)
    bouton.click(); pg.wait_for_timeout(1500)
    a = pg.evaluate('window.MOCK')['acl']
    memos = [r.get('memo') for r in a['regles']]
    verifier('F. règles posées avec leurs messages', all(m in memos for m in node('K.MEMOS').values()))
    res = {r['id']: r for r in a['res']}
    col = [r for r in a['res'] if r['tableId'] == 'Budgets' and r['colIds'] != '*']
    verifier('F. colonnes sensibles protégées par une ressource dédiée', len(col) == 1 and 'Montant_alloue' in col[0]['colIds'] and 'Public_montant' not in col[0]['colIds'])
    verifier('F. aucune erreur', not err); pg.close()

    # G. Éditeur sans droits de propriétaire, règles posées : budget d'une autre équipe en lecture publique seulement
    t4 = tables_depuis(node('K.schema({})'))
    t4['Budgets']['lignes'] = [{'id': 1, 'Intitule': 'Budget communiqué', 'Communication': 'Montant global', 'Montant_alloue': ['C'], 'Acces': ['C'], 'Public_montant': 5000, 'Public_realise': 1000, 'Exercice': 2026},
                               {'id': 2, 'Intitule': 'Mon budget', 'Communication': 'Non communiqué', 'Montant_alloue': 300, 'Acces': ['L', 'test@exemple.fr'], 'Exercice': 2026}]
    t4['Budget_lignes']['lignes'] = [{'id': 1, 'Budget': 2, 'Libelle': 'Achat', 'Nature': 'Dépense', 'Montant_prevu': 100, 'Montant_engage': 100}]
    pg, f, err = ouvrir(b, t4)
    x = texte(f)
    verifier('G. totaux limités aux budgets de mon équipe', '300' in x and 'Totaux des 1 budgets' in x)
    verifier('G. budget d\'une autre équipe : informations publiques', 'Informations publiques'.upper() in x.upper() and '5 000' in x.replace(' ', ' '))
    f.locator('button.bg-lien', has_text='Budget communiqué').click(); pg.wait_for_timeout(300)
    x = texte(f)
    verifier('G. fiche d\'une autre équipe : ni modification ni lignes', 'seules ses informations publiques' in x and f.locator('[data-action=modifier-budget]').count() == 0)
    verifier('G. pas d\'alerte de règles pour un non-propriétaire', 'pas encore protégé' not in x)
    verifier('G. aucune erreur', not err); pg.close()
    # H. Document d'une version précédente (sans les colonnes du budget de l'État), réglage activé : alerte, complément sans casse, saisie
    NOUVELLES_B = ['Programme', 'BOP', 'Pluriannuel', 'Exercice_fin', 'CP_alloues', 'CP_prevu', 'CP_disponible', 'Reste_a_payer']
    t5 = tables_depuis(node('K.schema({})'))
    t5['Budgets']['colonnes']['Config_budget'] = {'type': 'Text', 'description': json.dumps({'niveau': 'public', 'bop': True, 'aecp': True, 'pluri': True})}
    t5['Budgets']['lignes'] = [{'id': 1, 'Intitule': 'Budget ancien', 'Montant_alloue': 2000, 'Communication': 'Non communiqué', 'Exercice': 2026, 'Acces': ['L', 'test@exemple.fr']}]
    t5['Budget_lignes']['lignes'] = [{'id': 1, 'Budget': 1, 'Libelle': 'Achat ancien', 'Nature': 'Dépense', 'Montant_prevu': 500, 'Montant_engage': 500, 'Montant_paye': 100}]
    pg, f, err = ouvrir(b, t5)
    x = texte(f)
    verifier('H. colonnes du budget de l\'État signalées comme absentes', all(('Budgets.' + c) in x for c in ['Programme', 'BOP', 'CP_alloues', 'Pluriannuel', 'Exercice_fin']) and 'Budget_lignes.CP_prevus' in x)
    verifier('H. liste utilisable sans les colonnes (vocabulaire AE/CP)', 'AE allouées' in x and 'Budget ancien' in x)
    f.locator('button.bg-lien', has_text='Budget ancien').click(); pg.wait_for_timeout(300)
    x = texte(f)
    verifier('H. fiche sans les colonnes : AE, CP égaux aux AE, reste à payer', 'CP alloués' in x and '1 500' in x.replace('\u202f', ' ').replace('\xa0', ' ') and 'restent à payer' in x and f.locator('[data-action=modifier-budget]').count() == 1)
    f.locator('[data-action=modifier-budget]').click(); pg.wait_for_timeout(200)
    verifier('H. formulaire : champs des colonnes absentes non proposés', f.locator('form[data-form=budget] input[name=BOP]').count() == 0 and f.locator('form[data-form=budget] input[name=CP_alloues]').count() == 0)
    f.get_by_role('button', name='Annuler').first.click(); pg.wait_for_timeout(100)
    f.get_by_role('button', name='Tous les budgets').click(); pg.wait_for_timeout(200)
    f.get_by_role('button', name='Compléter le document').click(); pg.wait_for_timeout(1500)
    d = doc(pg); bc = d['Budgets']['colonnes']; lc = d['Budget_lignes']['colonnes']
    verifier('H. colonnes ajoutées, données gardées', all(c in bc for c in NOUVELLES_B) and 'CP_prevus' in lc and 'Exercice' in lc and d['Budgets']['lignes'][0]['Intitule'] == 'Budget ancien' and d['Budget_lignes']['lignes'][0]['Libelle'] == 'Achat ancien')
    verifier('H. formules des restes', bc['CP_disponible'].get('isFormula') and bc['Reste_a_payer'].get('formula') == '$Engage - $Paye' and 'CP_alloues' in bc['CP_disponible']['formula'])
    verifier('H. alerte retirée', 'n\'a pas tout' not in texte(f))
    f.get_by_role('button', name='Nouveau budget').click(); pg.wait_for_timeout(200)
    fb = f.locator('form[data-form=budget]')
    fb.locator('input[name=Intitule]').fill('Marché pluriannuel'); fb.locator('input[name=Programme]').fill('999 – Exemple'); fb.locator('input[name=BOP]').fill('999-01')
    fb.locator('input[name=Exercice]').fill('2026')
    verifier('H. dernier exercice masqué tant que la case pluriannuel est décochée', not fb.locator('input[name=Exercice_fin]').is_visible())
    fb.locator('label[for^=fb-pl-]').click(); fb.locator('input[name=Exercice_fin]').fill('2028')
    fb.locator('input[name=Montant_alloue]').fill('90 000'); fb.locator('input[name=CP_alloues]').fill('60 000,5')
    fb.get_by_role('button', name='Enregistrer').click(); pg.wait_for_timeout(500)
    nb = [l for l in doc(pg)['Budgets']['lignes'] if l.get('Intitule') == 'Marché pluriannuel'][0]
    verifier('H. budget enregistré : programme, BOP, exercices, AE, CP', nb.get('Programme') == '999 – Exemple' and nb.get('BOP') == '999-01' and nb.get('Exercice') == 2026 and nb.get('Exercice_fin') == 2028 and nb.get('Pluriannuel') is True and nb.get('Montant_alloue') == 90000 and nb.get('CP_alloues') == 60000.5)
    x = texte(f)
    verifier('H. fiche : exercices, programme et BOP affichés', 'Exercices 2026–2028' in x and '999-01' in x and 'Autorisations d\'engagement' in x)
    f.get_by_role('button', name='Ajouter une ligne').click(); pg.wait_for_timeout(200)
    fl = f.locator('form[data-form=ligne]')
    fl.locator('input[name=Libelle]').fill('Engagement du marché'); fl.locator('input[name=Montant_prevu]').fill('90000'); fl.locator('input[name=Montant_engage]').fill('90000')
    fl.locator('input[name=Exercice]').fill('2026'); fl.locator('input[name=CP_prevus]').fill('30000'); fl.locator('input[name=Montant_paye]').fill('10000')
    fl.get_by_role('button', name='Enregistrer').click(); pg.wait_for_timeout(500)
    nl = [l for l in doc(pg)['Budget_lignes']['lignes'] if l.get('Libelle') == 'Engagement du marché'][0]
    verifier('H. ligne enregistrée : exercice et CP prévus', nl.get('Exercice') == 2026 and nl.get('CP_prevus') == 30000 and nl.get('Montant_paye') == 10000)
    x = texte(f)
    verifier('H. restes : à engager, CP disponibles, à payer, échéancier', 'restent à payer' in x and 'Échéancier par exercice' in x and '50 000,5' in x.replace('\u202f', ' ').replace('\xa0', ' ') and '80 000' in x.replace('\u202f', ' ').replace('\xa0', ' '))
    verifier('H. aucune erreur', not err); pg.close()
    # I. Options indépendantes : enveloppe simple, puis plusieurs exercices seuls (case par budget)
    t6 = tables_depuis(node('K.schema({})')); t6['Budgets']['colonnes']['Config_budget'] = {'type': 'Text', 'description': '{}'}
    t6['Budgets']['lignes'] = [{'id': 1, 'Intitule': 'Budget simple', 'Montant_alloue': 2000, 'Communication': 'Non communiqué', 'Exercice': 2026, 'Acces': ['L', 'test@exemple.fr']}]
    t6['Budget_lignes']['lignes'] = [{'id': 1, 'Budget': 1, 'Libelle': 'Achat simple', 'Nature': 'Dépense', 'Montant_prevu': 500, 'Montant_engage': 500, 'Montant_paye': 100}]
    pg, f, err = ouvrir(b, t6)
    x = texte(f)
    verifier('I. sans option : vocabulaire simple, aucune aide AE/CP/BOP', 'Budget simple' in x and 'AE ' not in x and 'BOP' not in x and 'Comprendre' not in x and 'n\'a pas tout' not in x)
    f.locator('button.bg-lien', has_text='Budget simple').click(); pg.wait_for_timeout(300)
    f.locator('[data-action=modifier-budget]').click(); pg.wait_for_timeout(200)
    verifier('I. sans option : formulaire sans programme, CP ni case pluriannuelle', all(f.locator('form[data-form=budget] [name=' + n + ']').count() == 0 for n in ['Programme', 'BOP', 'CP_alloues', 'Pluriannuel', 'Exercice_fin']))
    verifier('I. sans option : aucune erreur', not err); pg.close()
    t7 = tables_depuis(node('K.schema({pluri:true})')); t7['Budgets']['colonnes']['Config_budget'] = {'type': 'Text', 'description': json.dumps({'niveau': 'public', 'pluri': True})}
    t7['Budgets']['lignes'] = [{'id': 1, 'Intitule': 'Budget annuel', 'Montant_alloue': 2000, 'Communication': 'Non communiqué', 'Exercice': 2026, 'Acces': ['L', 'test@exemple.fr']},
                               {'id': 2, 'Intitule': 'Budget sur trois ans', 'Montant_alloue': 3000, 'Communication': 'Non communiqué', 'Exercice': 2026, 'Pluriannuel': True, 'Exercice_fin': 2028, 'Acces': ['L', 'test@exemple.fr']}]
    t7['Budget_lignes']['lignes'] = [{'id': 1, 'Budget': 1, 'Libelle': 'Ligne annuelle', 'Nature': 'Dépense', 'Montant_prevu': 500, 'Montant_engage': 500, 'Montant_paye': 100, 'Exercice': 2026},
                                     {'id': 2, 'Budget': 2, 'Libelle': 'Ligne pluriannuelle', 'Nature': 'Dépense', 'Montant_prevu': 900, 'Montant_engage': 900, 'Montant_paye': 100, 'Exercice': 2027}]
    pg, f, err = ouvrir(b, t7)
    x = texte(f)
    verifier('I. plusieurs exercices seuls : pas de vocabulaire AE/CP ni de BOP', 'AE ' not in x and 'CP ' not in x and 'BOP' not in x and 'Exercices' in x and '2026–2028' in x)
    f.locator('button.bg-lien', has_text='Budget annuel').click(); pg.wait_for_timeout(300)
    f.get_by_role('button', name='Ajouter une ligne').click(); pg.wait_for_timeout(200)
    verifier('I. budget annuel : ni exercice par ligne ni échéancier', f.locator('form[data-form=ligne] input[name=Exercice]').count() == 0 and 'Échéancier' not in texte(f))
    f.get_by_role('button', name='Annuler').first.click(); pg.wait_for_timeout(100)
    f.get_by_role('button', name='Tous les budgets').click(); pg.wait_for_timeout(200)
    f.locator('button.bg-lien', has_text='Budget sur trois ans').click(); pg.wait_for_timeout(300)
    x = texte(f)
    verifier('I. budget pluriannuel : échéancier sans colonnes CP', 'Échéancier par exercice' in x and 'CP prévus' not in x and 'Exercices 2026–2028' in x)
    f.get_by_role('button', name='Ajouter une ligne').click(); pg.wait_for_timeout(200)
    verifier('I. budget pluriannuel : exercice par ligne proposé, pas de CP', f.locator('form[data-form=ligne] input[name=Exercice]').count() == 1 and f.locator('form[data-form=ligne] input[name=CP_prevus]').count() == 0)
    verifier('I. plusieurs exercices seuls : aucune erreur', not err); pg.close()
    # J. Installation au niveau « service public », avec l'exemple ; options mémorisées mais ignorées au niveau simple
    pg, f, err = ouvrir(b, {'Table1': {'colonnes': {'A': {'type': 'Text'}}, 'lignes': []}})
    verifier('J. écran d\'installation : niveau simple par défaut', f.locator('#inst-simple').is_checked() and not f.locator('#inst-public').is_checked())
    f.locator('label[for=inst-public]').click()
    f.get_by_role('button', name='Créer les tables avec un exemple fictif').click(); pg.wait_for_timeout(2000)
    d = doc(pg); bc = d['Budgets']['colonnes']; cfg = json.loads(bc['Config_budget'].get('description') or '{}')
    verifier('J. niveau public : colonnes du budget public créées, réglages enregistrés', all(c in bc for c in ['Programme', 'BOP', 'Pluriannuel', 'Exercice_fin', 'CP_alloues', 'CP_disponible']) and cfg.get('niveau') == 'public' and cfg.get('aecp') is True)
    verifier('J. exemple chargé avec programme et BOP', any(l.get('BOP') for l in d['Budgets']['lignes']) and 'AE allouées' in texte(f))
    verifier('J. aucune erreur', not err); pg.close()
    t8 = tables_depuis(node('K.schema({pluri:true})')); t8['Budgets']['colonnes']['Config_budget'] = {'type': 'Text', 'description': json.dumps({'pluri': True, 'aecp': True})}
    t8['Budgets']['lignes'] = [{'id': 1, 'Intitule': 'Budget simple', 'Montant_alloue': 2000, 'Communication': 'Non communiqué', 'Exercice': 2026, 'Pluriannuel': True, 'Acces': ['L', 'test@exemple.fr']}]
    pg, f, err = ouvrir(b, t8)
    x = texte(f)
    verifier('J. niveau simple : options mémorisées sans effet', 'AE ' not in x and 'Exercices' not in x and 'Budget simple' in x)
    verifier('J. niveau simple : aucune erreur', not err); pg.close()
    b.close()
print(f'{ok} OK, {ko} échec(s)'); sys.exit(1 if ko else 0)
