"""Rythme de la dépense et import de lignes (démonstration : écritures simulées).
PORT=… python3 tests/test_rythme_import.py"""
import os, datetime
from playwright.sync_api import sync_playwright
PORT = os.environ.get('PORT', '8792')
ok = ko = 0
def verifier(nom, cond, detail=''):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom + ('' if cond else ' — ' + str(detail))); ok += bool(cond); ko += (not cond)
CSV = ('Objet;Mt engagé TTC;Date pièce;Tiers;Réf\nImpression du livret;1 240,00;12/03/2026;Imprimerie A;F-12\nLocation;300,00 €;01/04/2026;Commune M;F-13\n'
       'Rédaction et relecture;3500;;;\nTraiteur;4 50,00;02/04/2026;Traiteur C;\n;12;;;\n<img src=x onerror=window.PIEGE=1>;10;;;\n')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1200, 'height': 900}); erreurs = []
    pg.clock.set_fixed_time(datetime.datetime(2026, 9, 12, 12))
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.goto(f'http://localhost:{PORT}/index.html#/budget/1'); pg.wait_for_selector('.bg-rythme'); pg.wait_for_timeout(300)
    bloc = pg.locator('.bg-bloc', has_text='Rythme de la dépense')
    verifier('courbe dessinée, enveloppe et engagé écrits', '12 000' in bloc.inner_text().replace('\u202f', ' ') and '6 300' in bloc.locator('svg').inner_html().replace('\u202f', ' '))
    verifier('alerte dite au conditionnel, repère et non prévision', 'À ce rythme' in bloc.inner_text() and 'un repère, pas une prévision comptable' in bloc.inner_text())
    verifier('valeurs par mois en tableau', bloc.locator('tbody tr').count() == 9)
    pg.goto(f'http://localhost:{PORT}/index.html#/budget/6'); pg.wait_for_timeout(500)
    verifier('budget pluriannuel : pas de courbe', pg.locator('.bg-rythme').count() == 0)
    pg.goto(f'http://localhost:{PORT}/index.html#/budget/1'); pg.wait_for_timeout(500)
    avant = pg.locator('.bg-table--serre tbody tr').count()
    pg.locator('[data-action=ouvrir-import]').click()
    pg.set_input_files('#imp-fichier', {'name': 'export.csv', 'mimeType': 'text/csv', 'buffer': CSV.encode('cp1252')}); pg.wait_for_timeout(400)
    verifier('fichier d\'un ancien tableur lu avec ses accents, colonnes devinées', pg.locator('#imp-Libelle option:checked').inner_text() == 'Objet' and pg.locator('#imp-Montant_engage option:checked').inner_text() == 'Mt engagé TTC' and pg.locator('#imp-Reference option:checked').inner_text() == 'Réf')
    res = pg.locator('.bg-import tbody tr').evaluate_all("l => l.map(r => r.lastElementChild.textContent)")
    verifier('aperçu ligne par ligne', res == ['Nouvelle', 'Nouvelle', 'Déjà présente', 'Montant illisible', 'Libellé manquant', 'Nouvelle'], res)
    verifier('contenu du fichier jamais interprété', pg.evaluate('window.PIEGE') is None and '<img' in pg.locator('.bg-import tbody').inner_text())
    pg.select_option('#imp-Libelle', ''); pg.wait_for_timeout(200)
    verifier('sans libellé : rien à importer', pg.locator('[data-action=importer-lignes]').is_disabled())
    pg.select_option('#imp-Libelle', '0'); pg.wait_for_timeout(200)
    pg.locator('[data-action=importer-lignes]').click(); pg.wait_for_timeout(500)
    verifier('trois lignes ajoutées, annonce', pg.locator('.bg-table--serre tbody tr').count() == avant + 3 and '3 lignes importées' in pg.locator('.bg-alerte').inner_text(), pg.locator('.bg-table--serre tbody tr').count())
    pg.locator('[data-action=ouvrir-import]').click(); pg.set_input_files('#imp-fichier', {'name': 'export.csv', 'mimeType': 'text/csv', 'buffer': CSV.encode('utf-8')}); pg.wait_for_timeout(400)
    verifier('même fichier une seconde fois : tout est déjà présent', pg.locator('.bg-import tbody').inner_text().upper().count('DÉJÀ PRÉSENTE') == 4 and pg.locator('[data-action=importer-lignes]').is_disabled())
    pg.locator('[data-action=abandonner-import]').click(); pg.wait_for_timeout(200)
    verifier('abandonner ne change rien', pg.locator('.bg-table--serre tbody tr').count() == avant + 3)
    pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(600)
    verifier('téléphone : courbe redessinée à la largeur', pg.locator('.bg-rythme').evaluate('e => e.getBoundingClientRect().width / e.viewBox.baseVal.width') > 0.95)
    verifier('aucune erreur JavaScript', not erreurs, erreurs)
    b.close()
print(f'\n{ok} OK, {ko} échec(s)')
raise SystemExit(1 if ko else 0)
