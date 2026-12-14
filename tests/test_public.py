"""Page publique : lecture sans compte, par l'API REST de Grist (simulée ici), comme après installation des règles d'accès.
Serveur attendu : la racine du dépôt sur PORT (par défaut 8791).
Lancer : PORT=8791 python3 tests/test_public.py"""
import os, sys, json
from urllib.parse import quote
from playwright.sync_api import sync_playwright
PORT = os.environ.get('PORT', '8791')
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)

BASE = 'https://grist.test/o/org/api/docs/DOC'
COLS = ['Intitule', 'Projet_nom', 'Exercice', 'Communication', 'Message_public', 'Public_montant', 'Public_realise', 'Public_repartition', 'Config_budget']
TYPES = {'Exercice': 'Int', 'Public_montant': 'Numeric', 'Public_realise': 'Numeric'}
# Ce que Grist renvoie à un visiteur une fois les règles posées : budgets communiqués, colonnes publiques seulement.
BUDGETS = [
    {'id': 1, 'fields': {'Intitule': 'Livret d\'accueil', 'Projet_nom': 'Accueil des agents', 'Exercice': 2026, 'Communication': 'Montant et répartition', 'Message_public': 'Crédits de formation.',
                         'Public_montant': 12000, 'Public_realise': 3500, 'Public_repartition': json.dumps({'Prestations': 6300, 'Matériel': 3200}), 'Config_budget': None}},
    {'id': 2, 'fields': {'Intitule': 'Journée d\'intégration', 'Projet_nom': '', 'Exercice': 2026, 'Communication': 'Montant global', 'Message_public': '',
                         'Public_montant': 4500, 'Public_realise': 0, 'Public_repartition': None, 'Config_budget': None}}]
demandes = []
def repondre(route):
    u = route.request.url; demandes.append(u)
    if u.endswith('/DOC/tables'):
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'tables': [{'id': 'Budgets', 'fields': {'tableRef': 1}}, {'id': 'Budget_lignes', 'fields': {'tableRef': 2}}]}))
    if '/tables/Budget_lignes/' in u:
        return route.fulfill(status=403, content_type='application/json', body='{"error":"Blocked by table read access rules"}')
    if u.endswith('/tables/Budgets/columns'):
        cfg = json.dumps({'page': {'titre': 'Budgets du service', 'sousTitre': 'Ce que nous finançons'}})
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'columns': [{'id': c, 'fields': {'type': TYPES.get(c, 'Text'), 'parentId': 1, 'colRef': i + 1, 'description': cfg if c == 'Config_budget' else ''}} for i, c in enumerate(COLS)]}))
    if u.endswith('/tables/Budgets/records'):
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'records': BUDGETS}))
    return route.fulfill(status=404, body='')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 900}); err = []
    pg.on('pageerror', lambda e: err.append(str(e)))
    pg.route('https://grist.test/**', repondre)
    pg.route('**/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=''))
    pg.goto(f'http://localhost:{PORT}/index.html?public=1&table=Budgets&doc=' + quote('https://grist.test/o/org/doc/DOC')); pg.wait_for_timeout(2000)
    x = pg.locator('#bg-app').inner_text()
    verifier('page publique : cartes des budgets communiqués', pg.locator('.bg-carte').count() == 2 and 'Livret d\'accueil' in x and 'Accueil des agents' in x)
    verifier('page publique : montants, réalisé, répartition', '12 000' in x.replace(' ', ' ') and '29 %' in x and 'Prestations' in x and '16 500' in x.replace(' ', ' '))
    verifier('page publique : en-tête réglé dans le document', 'Budgets du service' in pg.locator('body').inner_text())
    verifier('page publique : ni navigation, ni éditeur, ni bouton d\'écriture', pg.locator('.bg-nav').count() == 0 and pg.locator('.cl-barre').count() == 0 and pg.locator('#bg-app button:visible').count() == 0)
    verifier('page publique : les lignes ne sont jamais demandées', not any('/tables/Budget_lignes/records' in u for u in demandes))
    verifier('page publique : bandeau de démonstration masqué', pg.locator('#bg-demo').is_hidden())
    verifier('aucune erreur JavaScript', not err)
    if err: print(err)
    b.close()
print(f'{ok} OK, {ko} échec(s)'); sys.exit(1 if ko else 0)
