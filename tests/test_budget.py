"""Parcours de la démonstration (données fictives, rien n'est enregistré).
Serveur attendu : la racine du dépôt sur PORT (par défaut 8791).
Lancer : PORT=8791 python3 tests/test_budget.py"""
import os, sys
from playwright.sync_api import sync_playwright
PORT = os.environ.get('PORT', '8791')
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1300, 'height': 900}); err = []
    pg.on('pageerror', lambda e: err.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and err.append(m.text))
    pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_timeout(1500)
    app = pg.locator('#bg-app')
    x = app.inner_text()
    verifier('liste : six budgets fictifs', app.locator('table:has(> caption:text-is("Budgets")) tbody tr').count() == 6)
    verifier('liste : totaux des budgets', '145\u202f500' in x.replace('\u00a0', '\u202f') and 'AE allouées' in x)
    verifier('liste : dépassement signalé', 'AE engagées au-delà des AE allouées'.lower() in x.lower())
    app.locator('summary', has_text='Comprendre ces termes').click(); pg.wait_for_timeout(100); xc = app.inner_text()
    verifier('liste : page « Comprendre » avec exemple chiffré', 'Comprendre ces termes' in xc and 'Exemple : un marché de travaux' in xc and 'Budget pluriannuel' in xc)
    verifier('barre commune de l\'éditeur', pg.locator('.cl-barre', has_text='Widget budget').count() == 1 and pg.locator('.cl-onglets button', has_text='Publication').count() == 1)
    pg.select_option('#bg-f-ex', index=2); pg.wait_for_timeout(200)
    verifier('filtre exercice : un budget de l\'an passé', app.locator('table:has(> caption:text-is("Budgets")) tbody tr').count() == 1)
    pg.select_option('#bg-f-ex', index=0); pg.fill('#bg-recherche', 'journée'); pg.wait_for_timeout(200)
    verifier('recherche', app.locator('table:has(> caption:text-is("Budgets")) tbody tr').count() == 1 and pg.evaluate('document.activeElement.id') == 'bg-recherche')
    pg.fill('#bg-recherche', ''); pg.wait_for_timeout(200)

    # Création d'un budget, rattaché à un projet et à un volet
    app.get_by_role('button', name='Nouveau budget').click(); pg.wait_for_timeout(200)
    f = app.locator('form[data-form=budget]')
    f.locator('input[name=Intitule]').fill('Atelier de lancement')
    f.locator('select[name=Projet]').select_option(label="Simplifier l'accueil des nouveaux agents"); pg.wait_for_timeout(100)
    verifier('formulaire : volets du projet choisi', f.locator('select[name=Volet] option').count() == 4)
    f.locator('select[name=Volet]').select_option(label='Connaître les besoins')
    f.locator('input[name=Montant_alloue]').fill('2 500,50')
    f.locator('label', has_text='Montant global').click()
    f.get_by_role('button', name='Enregistrer').click(); pg.wait_for_timeout(300)
    x = app.inner_text()
    verifier('création : fiche du nouveau budget ouverte', 'Atelier de lancement' in x and 'Connaître les besoins' in x and '2 500,5' in x.replace(' ', ' '))

    # Lignes
    app.get_by_role('button', name='Ajouter une ligne').click(); pg.wait_for_timeout(200)
    lf = app.locator('form[data-form=ligne]')
    lf.locator('input[name=Libelle]').fill('Animation'); lf.locator('input[name=Montant_prevu]').fill('1800')
    lf.locator('input[name=Montant_engage]').fill('1 800')
    lf.get_by_role('button', name='Enregistrer').click(); pg.wait_for_timeout(300)
    x = app.inner_text()
    verifier('ligne ajoutée, état Engagé, totaux à jour', 'Animation' in x and 'ENGAGÉ' in x.upper() and '700,5' in x.replace(' ', ' '))
    app.locator('[data-modifier-ligne]').first.click(); pg.wait_for_timeout(200)
    lf = app.locator('form[data-form=ligne]')
    lf.locator('input[name=Montant_paye]').fill('1800'); lf.get_by_role('button', name='Enregistrer').click(); pg.wait_for_timeout(300)
    verifier('ligne modifiée : payée', 'PAYÉ' in app.inner_text().upper())
    app.locator('[data-supprimer-ligne]').first.click(); pg.wait_for_timeout(200)
    verifier('suppression d\'une ligne : confirmation dans la page', app.get_by_role('button', name='Oui').count() == 1)
    app.get_by_role('button', name='Oui').click(); pg.wait_for_timeout(300)
    verifier('ligne supprimée', 'Animation' not in app.inner_text())

    # Modification puis suppression du budget
    app.get_by_role('button', name='Modifier', exact=True).click(); pg.wait_for_timeout(200)
    f = app.locator('form[data-form=budget]')
    verifier('modification : formulaire prérempli', f.locator('input[name=Intitule]').input_value() == 'Atelier de lancement')
    f.locator('input[name=Intitule]').fill('Atelier de lancement (révisé)'); f.get_by_role('button', name='Enregistrer').click(); pg.wait_for_timeout(300)
    verifier('modification enregistrée', 'Atelier de lancement (révisé)' in app.inner_text())
    app.get_by_role('button', name='Supprimer', exact=True).click(); pg.wait_for_timeout(200)
    verifier('suppression du budget : confirmation', 'Supprimer ce budget ?' in app.inner_text())
    app.locator('[data-action=confirmer-suppression-budget]').click(); pg.wait_for_timeout(300)
    verifier('budget supprimé, retour à la liste', app.locator('table:has(> caption:text-is("Budgets")) tbody tr').count() == 6 and 'Atelier de lancement' not in app.inner_text())

    # Fiche : alertes, répartition, ce que voit le public
    app.locator('button.bg-lien', has_text='Développement du tableau de bord').click(); pg.wait_for_timeout(300)
    x = app.inner_text()
    verifier('fiche : dépassement chiffré', 'dépassent les AE allouées de 500' in x.replace(' ', ' '))
    verifier('fiche : budget non communiqué annoncé', 'n\'est pas communiqué' in x)
    app.get_by_role('button', name='Tous les budgets').click(); pg.wait_for_timeout(200)
    app.locator('button.bg-lien', has_text='Aménagement').click(); pg.wait_for_timeout(300)
    x = app.inner_text()
    verifier('fiche : recettes et cofinancements', 'Recettes et cofinancements' in x and '10 000' in x.replace(' ', ' '))
    pg.select_option('#bg-fl', 'Recette'); pg.wait_for_timeout(200)
    verifier('filtre des lignes : recettes', app.locator('.bg-bloc table tbody tr').count() >= 1 and 'Mobilier' not in app.inner_text())

    # Communication
    app.get_by_role('button', name='Communication').click(); pg.wait_for_timeout(300)
    x = app.inner_text()
    verifier('communication : seulement les budgets communiqués', app.locator('.bg-carte').count() == 3 and 'Aménagement' not in x and 'Développement' not in x)
    verifier('communication : jamais de ligne ni de note', 'Mobilier' not in x and 'Rédaction et relecture' not in x and 'devis' not in x.lower())
    verifier('communication : répartition seulement si permise', app.locator('.bg-carte', has_text='Journée d\'intégration').locator('.bg-barres').count() == 0 and app.locator('.bg-carte', has_text='Livret d\'accueil').first.locator('.bg-barres').count() == 1)

    # Réglages et données
    pg.locator('.cl-onglets button', has_text='Réglages').click(); pg.wait_for_timeout(300)
    verifier('réglages : catégories et seuil', pg.locator('#rg-cat').count() == 1 and pg.locator('#rg-seuil').count() == 1)
    pg.locator('.cl-barre button:not([data-cl-enregistrer]), .cl-sous button', has_text='Dépenses').click(); pg.wait_for_timeout(300)
    verifier('réglages : niveau public coché, trois options, réglages d\'affichage', pg.locator('#rg-niveau-public').is_checked() and all(pg.locator('#rg-' + k).count() == 1 for k in ['bop', 'aecp', 'pluri', 'recettes', 'repartition']))
    pg.locator('label[for=rg-niveau-simple]').click(); pg.wait_for_timeout(300)
    verifier('réglages : niveau simple masque les options du budget public', pg.locator('#rg-bop').count() == 0 and pg.locator('#rg-aecp').count() == 0 and pg.locator('#rg-pluri').count() == 0 and pg.locator('#rg-recettes').count() == 1)
    pg.locator('label[for=rg-niveau-public]').click(); pg.wait_for_timeout(300)
    verifier('réglages : retour au niveau public, options conservées', pg.locator('#rg-aecp').is_checked() and pg.locator('#rg-pluri').is_checked())
    pg.locator('.cl-barre button:not([data-cl-enregistrer]), .cl-sous button', has_text='Données').click(); pg.wait_for_timeout(300)
    t = pg.locator('body').inner_text()
    verifier('données : règles proposées listées', 'Le détail d\'un budget n\'est visible que par son équipe'.lower() in t.lower() or 'équipe du budget' in t)
    pg.locator('.cl-onglets button', has_text='Publication').click(); pg.wait_for_timeout(300)
    verifier('publication : avertissement sur les règles', 'règles d\'accès' in pg.locator('body').inner_text())
    verifier('aucune erreur JavaScript', not err)
    if err: print(err)
    b.close()
print(f'{ok} OK, {ko} échec(s)'); sys.exit(1 if ko else 0)
