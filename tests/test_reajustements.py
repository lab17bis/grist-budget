"""Budget : adresses, reconduction, erreurs sous les champs, focus et thème communs.
Lancer un serveur à la racine (python3 -m http.server 8841), puis : python3 tests/test_reajustements.py"""
import os, json
from playwright.sync_api import sync_playwright
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)
PORT = os.environ.get('PORT', 8841); BASE = f'http://localhost:{PORT}/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    erreurs = []
    def page(suite='index.html?demo', l=1200, prep=None):
        pg = b.new_page(viewport={'width': l, 'height': 900}, locale='fr-FR'); pg.on('pageerror', lambda e: erreurs.append(str(e)))
        pg.route('https://**', lambda r: r.fulfill(status=200, body='', content_type='application/javascript'))
        if prep: prep(pg)
        pg.goto(BASE + suite); pg.wait_for_timeout(1800); return pg
    actif = lambda pg, k='id': pg.evaluate('k => document.activeElement[k]', k)
    pg = page()
    nb = pg.locator('[data-fiche]').count()
    pg.locator('[data-fiche]').first.click(); pg.wait_for_timeout(300)
    fiche = pg.url
    verifier('fiche : adresse propre, titre de page, focus sur le titre', '#/budget/' in fiche and pg.locator('h1').first.inner_text() in pg.title() and actif(pg, 'tagName') == 'H1')
    pg.go_back(); pg.wait_for_timeout(300)
    verifier('bouton Retour : liste', '#/budget/' not in pg.url and pg.locator('[data-fiche]').count() == nb)
    pg.goto(fiche); pg.reload(); pg.wait_for_timeout(1500)
    annee = pg.locator('#bg-app').inner_text()
    pg.click('[data-action=reconduire-budget]'); pg.wait_for_timeout(300)
    verifier('reconduire : fenêtre', pg.locator('dialog.fr-modal--opened').count() == 1)
    pg.click('dialog button[type=submit]'); pg.wait_for_timeout(500)
    verifier('reconduire : nouvelle fiche ouverte', '#/budget/' in pg.url and pg.url != fiche and pg.locator('dialog').count() == 0)
    pg.click('[data-action=modifier-budget]'); pg.fill('[name=Intitule]', ''); pg.locator('form [type=submit]').first.click(); pg.wait_for_timeout(200)
    verifier('champ obligatoire : erreur sous le champ, focus dessus', pg.locator('.fr-error-text').count() >= 1 and actif(pg, 'name') == 'Intitule' and pg.locator('[name=Intitule]').get_attribute('aria-invalid') == 'true')
    pg.locator('.pd-theme select:visible').first.select_option('dark'); pg.wait_for_timeout(200)
    verifier('thème sombre', pg.evaluate("document.documentElement.getAttribute('data-fr-theme')") == 'dark')
    pg.reload(); pg.wait_for_timeout(1200)
    verifier('thème gardé au rechargement', pg.evaluate("document.documentElement.getAttribute('data-fr-theme')") == 'dark')
    verifier('aucune erreur JavaScript', not erreurs)
    if erreurs: print(erreurs[:3])
    b.close()
print(f'{ok} OK, {ko} échec(s)'); raise SystemExit(1 if ko else 0)
