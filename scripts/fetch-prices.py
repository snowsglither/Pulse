"""Actualise src/data/prices.json depuis les fiches publiques d'ALDI Belgique (autorisées par robots.txt).
Usage : python -I scripts/fetch-prices.py   puis   npm run build
Colruyt : les fiches produit sont interdites aux robots, elles ne sont pas collectées."""
import datetime, json, re, time, urllib.request

BASE = 'https://www.aldi.be/fr/product/'
# aliment, fiche, contenu d'un paquet dans l'unité de l'aliment (g, ml ou pièces), précision
PRODUCTS = [
    ('poulet', 'des-de-filet-de-poulet-1065', 1000, 'en dés'),
    ('dinde', 'escalopes-de-dinde-9566', 1200, ''),
    ('steak', 'steak-irlandais-1995', 300, ''),
    ('lardons', 'lardons-3002642', 250, ''),
    ('jambon_dinde', 'filet-de-dinde-ultra-fin-6727', 125, ''),
    ('thon', 'thon-au-naturel-3007721', 150, 'poids égoutté'),
    ('oeuf', 'oeufs-de-poules-elevees-au-sol-3011902', 18, ''),
    ('lait', 'lait-demi-ecreme-0602', 1000, ''),
    ('gouda', 'gouda-jeune-3001381', 400, ''),
    ('creme', 'creme-culinaire-1226', 250, '20 % de matières grasses'),
    ('riz', 'riz-cuisson-rapide-1911', 500, ''),
    ('pates', 'penne-1967', 500, ''),
    ('pain', 'pain-toast-blanc-7457', 500, ''),
    ('bun', 'pains-a-hamburger-6-pcs-3009828', 300, ''),
    ('tortilla', 'wraps-6-pcs-7906', 370, ''),
    ('haricots', 'haricots-verts-3002382', 1000, ''),
    ('brocoli', 'brocoli-6255', 500, ''),
    ('huile', 'huile-de-colza-3011814', 920, '1 l, environ 920 g'),
    ('mayo', 'mayonnaise-aux-oeufs-0830', 470, '500 ml, environ 470 g'),
]
out, today = [], datetime.date.today().isoformat()
for food, slug, pack, detail in PRODUCTS:
    url = BASE + slug + '.html'
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'PulsePriceCheck/1.0 (personal use)'})
        html = urllib.request.urlopen(req, timeout=60).read().decode('utf-8', 'replace')
        products = [json.loads(m) for m in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', html, re.S)]
        p = next(x for x in products if x.get('@type') == 'Product')
        price = float(p['offers']['price'])
        assert price > 0 and p['offers']['priceCurrency'] == 'EUR'
    except Exception as error:  # fiche disparue ou modifiée : pas de prix plutôt qu'un prix inventé
        print('IGNORÉ', food, url, error)
        continue
    name = p['name'].replace('\u00a0', ' ').replace('&apos;', '’')
    entry = dict(id=f'aldi-{food}', food=food, store='aldi', product=name + (f' ({detail})' if detail else ''),
                 packQty=pack, price=price, url=url, checkedAt=today, origin='verifie')
    brand = (p.get('brand') or {}).get('name')
    if brand:
        entry['brand'] = brand.replace('®', '').strip()
    out.append(entry)
    time.sleep(2)
with open('src/data/prices.json', 'w', encoding='utf-8') as fh:
    json.dump(out, fh, ensure_ascii=False, indent=1)
print(len(out), 'prix enregistrés')
