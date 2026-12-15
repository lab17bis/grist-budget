"""Réglage « Document de démonstration » (lot commun, commun/demonstration.js) dans grist-budget :
un budget créé porte une identité fictive (Cree_par) au lieu de l'adresse de la personne connectée.
API Grist simulée (tests/grist-mock.js). Lancer : PORT=8791 python3 tests/test_demonstration.py"""
import os, sys, json
from playwright.sync_api import sync_playwright
PORT = os.environ.get('PORT', '8791')
ICI = os.path.dirname(os.path.abspath(__file__))
ok = ko = 0
def verifier(nom, cond, detail=''):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom + ('' if cond or not detail else ' — ' + str(detail))); ok += bool(cond); ko += (not cond)
MOCK = open(os.path.join(ICI, 'grist-mock.js')).read()
HOTE = '<!DOCTYPE html><html><body style="margin:0"><iframe id="w" style="width:100%;height:100vh;border:0"></iframe><script>window.charger=function(u){document.getElementById("w").src=u;};</script></body></html>'
def ouvrir(b, tables, erreurs, ancre=''):
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.route('**/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=MOCK))
    pg.route(f'http://localhost:{PORT}/__hote.html', lambda r: r.fulfill(status=200, content_type='text/html', body=HOTE))
    pg.goto(f'http://localhost:{PORT}/__hote.html')
    m = {'tables': tables, 'table': 'Budgets', 'utilisateur': {'email': 'agent@exemple.fr', 'nom': 'Agent Test'}}
    pg.evaluate('([m,u]) => { window.MOCK = m; charger(u); }', [m, '/index.html' + ancre])
    pg.wait_for_timeout(1500)
    return pg, pg.frame_locator('#w')
doc = lambda pg: pg.evaluate('window.MOCK')['tables']
def creer(b, t, erreurs, intitule):
    pg, f = ouvrir(b, t, erreurs)
    f.get_by_role('button', name='Nouveau budget').click(); pg.wait_for_timeout(300)
    form = f.locator('form[data-form=budget]'); form.locator('input[name=Intitule]').fill(intitule)
    form.locator('button[type=submit]').first.click(); pg.wait_for_timeout(1000)
    t = doc(pg); txt = f.locator('body').inner_text(); pg.close()
    return [x for x in t['Budgets']['lignes'] if x.get('Intitule') == intitule], txt, t
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    erreurs = []
    pg, f = ouvrir(b, {'Autre': {'colonnes': {'X': {'type': 'Text'}}, 'lignes': []}}, erreurs)
    f.get_by_role('button', name='Créer les tables', exact=True).click(); pg.wait_for_timeout(2000)
    t = doc(pg); pg.close()
    bs, txt, t = creer(b, t, erreurs, 'Budget sans réglage')
    verifier('sans réglage : le budget porte l\'adresse de la personne connectée (inchangé)', len(bs) == 1 and bs[0].get('Cree_par') == 'agent@exemple.fr', bs)
    verifier('sans réglage : pas de bandeau', 'Document de démonstration' not in txt)
    col = t['Budgets']['colonnes']['Config_budget']
    conf = json.loads(col.get('description') or '{}'); conf['demonstration'] = True; col['description'] = json.dumps(conf)
    bs, txt, t = creer(b, t, erreurs, 'Budget de démonstration')
    verifier('démonstration : le budget porte l\'identité fictive', len(bs) == 1 and bs[0].get('Cree_par') == 'demonstration@exemple.fr', bs)
    verifier('démonstration : bandeau affiché', 'Document de démonstration' in txt)
    pg, f = ouvrir(b, t, erreurs, '#reglages'); pg.wait_for_timeout(600)
    if not f.locator('#rg-demo').count():
        f.locator('.cl-barre .cl-onglets label', has_text='Réglages').first.click(); pg.wait_for_timeout(600)
    verifier('réglages : case cochée', f.locator('#rg-demo').count() == 1 and f.locator('#rg-demo').is_checked())
    f.locator('label[for=rg-demo]').click(); f.get_by_role('button', name='Enregistrer').first.click(); pg.wait_for_timeout(1000)
    cfg = json.loads(doc(pg)['Budgets']['colonnes']['Config_budget'].get('description') or '{}')
    verifier('réglages : décocher puis enregistrer retire le réglage', 'demonstration' not in cfg, cfg)
    pg.close()
    verifier('aucune erreur JavaScript', not erreurs, erreurs)
    b.close()
print(f'{ok} réussis, {ko} échoués'); sys.exit(1 if ko else 0)
