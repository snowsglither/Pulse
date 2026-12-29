"""Génère src/data/foods.json depuis la table CIQUAL 2025 (ANSES, CC BY 4.0).
Usage : python -I scripts/build-foods.py <Table Ciqual 2025_ENG.xlsx>
Source : https://zenodo.org/records/17550133"""
import html
import json, re, sys, zipfile
from xml.etree import ElementTree as ET

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
# id, code CIQUAL, nom, unité, rayon, famille de protéines, grammes par pièce
FOODS = [
    ('poulet', '36017', 'Blanc de poulet cru', 'g', 'Boucherie', 'poulet', None),
    ('dinde', '36304', 'Escalope de dinde crue', 'g', 'Boucherie', 'dinde', None),
    ('hache', '6250', 'Haché de bœuf 5 % cru', 'g', 'Boucherie', 'boeuf', None),
    ('steak', '6206', 'Steak de bœuf (rumsteck) cru', 'g', 'Boucherie', 'boeuf', None),
    ('lardons', '28502', 'Lardons fumés crus', 'g', 'Boucherie', 'porc', None),
    ('jambon_dinde', '28964', 'Jambon de dinde en tranches', 'g', 'Frais', 'dinde', None),
    ('thon', '26039', 'Thon au naturel égoutté', 'g', 'Conserves', 'thon', None),
    ('oeuf', '22000', 'Œuf', 'piece', 'Frais', 'oeufs', 50),
    ('lait', '19041', 'Lait demi-écrémé', 'ml', 'Crémerie', 'laitier', None),
    ('gouda', '12736', 'Gouda', 'g', 'Crémerie', 'laitier', None),
    ('creme', '19430', 'Crème légère semi-épaisse', 'g', 'Crémerie', None, None),
    ('riz', '9100', 'Riz blanc cru', 'g', 'Épicerie', None, None),
    ('pates', '9810', 'Pâtes sèches crues', 'g', 'Épicerie', None, None),
    ('pain', '7200', 'Pain de mie', 'g', 'Boulangerie', None, None),
    ('bun', '7259', 'Pain à burger', 'g', 'Boulangerie', None, None),
    ('tortilla', '7815', 'Tortilla de blé (wrap)', 'g', 'Boulangerie', None, None),
    ('pdt', '4008', 'Pommes de terre crues épluchées', 'g', 'Légumes', None, None),
    ('haricots', '20070', 'Haricots verts surgelés', 'g', 'Surgelés', None, None),
    ('brocoli', '20057', 'Brocoli cru', 'g', 'Légumes', None, None),
    ('huile', '17130', 'Huile de colza', 'g', 'Épicerie', None, None),
    ('mayo', '11054', 'Mayonnaise', 'g', 'Épicerie', None, None),
]

# Aliments ajoutés ensuite : proposés seulement aux profils qui les acceptent (réglage extendedFoods).
EXTRA = [
    ('tofu', '20904', 'Tofu nature', 'g', 'Frais', 'tofu'),
    ('tempeh', '20917', 'Tempeh', 'g', 'Frais', 'tempeh'),
    ('seitan', '25598', 'Seitan', 'g', 'Frais', 'seitan'),
    ('lentilles', '20359', 'Lentilles sèches', 'g', 'Épicerie', 'lentilles'),
    ('pois_chiches', '20532', 'Pois chiches en conserve égouttés', 'g', 'Conserves', 'pois_chiches'),
    ('haricots_rouges', '20524', 'Haricots rouges en conserve égouttés', 'g', 'Conserves', 'haricots_rouges'),
    ('boisson_soja', '18901', 'Boisson au soja enrichie en calcium', 'ml', 'Crémerie', None),
    ('dessert_soja', '19693', 'Dessert au soja nature', 'g', 'Crémerie', None),
    ('saumon', '26036', 'Saumon cru', 'g', 'Poissonnerie', 'saumon'),
    ('cabillaud', '26043', 'Cabillaud cru', 'g', 'Poissonnerie', 'cabillaud'),
    ('sardine', '26034', 'Sardines à l’huile égouttées', 'g', 'Conserves', 'sardine'),
    ('crevettes', '10021', 'Crevettes crues', 'g', 'Poissonnerie', 'crevettes'),
    ('porc', '28204', 'Filet mignon de porc cru', 'g', 'Boucherie', 'porc'),
    ('fromage_blanc', '19646', 'Fromage blanc 2 à 3 %', 'g', 'Crémerie', 'laitier'),
    ('mozzarella', '19590', 'Mozzarella', 'g', 'Crémerie', 'laitier'),
    ('feta', '12060', 'Feta', 'g', 'Crémerie', 'laitier'),
    ('avoine', '32140', 'Flocons d’avoine', 'g', 'Épicerie', None),
    ('quinoa', '9340', 'Quinoa cru', 'g', 'Épicerie', None),
    ('semoule', '9610', 'Semoule de blé crue', 'g', 'Épicerie', None),
    ('boulgour', '9690', 'Boulgour cru', 'g', 'Épicerie', None),
    ('sarrasin', '9380', 'Sarrasin cru', 'g', 'Épicerie', None),
    ('polenta', '9614', 'Polenta crue', 'g', 'Épicerie', None),
    ('patate_douce', '4101', 'Patate douce crue', 'g', 'Légumes', None),
    ('banane', '13005', 'Banane', 'g', 'Fruits', None),
    ('pomme', '13039', 'Pomme', 'g', 'Fruits', None),
    ('fraises', '13014', 'Fraises', 'g', 'Fruits', None),
    ('carotte', '20009', 'Carotte crue', 'g', 'Légumes', None),
    ('courgette', '20020', 'Courgette crue', 'g', 'Légumes', None),
    ('oignon', '20034', 'Oignon cru', 'g', 'Légumes', None),
    ('poivron', '20087', 'Poivron rouge cru', 'g', 'Légumes', None),
    ('huile_olive', '17270', 'Huile d’olive', 'g', 'Épicerie', None),
    ('cacahuete', '15202', 'Beurre de cacahuète', 'g', 'Épicerie', None),
    ('noix', '15005', 'Cerneaux de noix', 'g', 'Épicerie', None),
]
# Allergènes et régimes. Les traces ne sont pas connues : toujours lire l'étiquette.
TAGS = {
    'gluten': 'pates pain bun tortilla seitan avoine semoule boulgour',
    'lait': 'lait gouda creme whey fromage_blanc mozzarella feta',
    'oeuf': 'oeuf mayo',
    'poisson': 'thon saumon cabillaud sardine',
    'crustaces': 'crevettes',
    'soja': 'tofu tempeh boisson_soja dessert_soja',
    'arachide': 'cacahuete',
    'coque': 'noix',
    'porc': 'lardons porc',
    'viande': 'poulet dinde hache steak lardons jambon_dinde porc',
}

def read_rows(path):
    z = zipfile.ZipFile(path)
    strings = [''.join(t.text or '' for t in si.iter(NS + 't'))
               for si in ET.fromstring(z.read('xl/sharedStrings.xml'))]
    for row in ET.fromstring(z.read('xl/worksheets/sheet1.xml')).iter(NS + 'row'):
        out = {}
        for c in row.findall(NS + 'c'):
            v = c.find(NS + 'v')
            if v is not None:
                col = re.match('[A-Z]+', c.get('r')).group()
                out[col] = strings[int(v.text)] if c.get('t') == 's' else v.text
        yield out

def num(value):
    if value is None:
        return None
    s = str(value).strip().replace(',', '.')
    if s in ('', '-'):
        return None
    if s == 'traces' or s.startswith('<'):
        return 0.0
    return round(float(s), 2)

table = {r.get('G'): r for r in read_rows(sys.argv[1])}
result = []
for fid, code, name, unit, aisle, family, piece in FOODS + [(*x, None) for x in EXTRA]:
    r = table[code]
    item = dict(id=fid, name=name, unit=unit, aisle=aisle, family=family,
                kcal=num(r.get('K')), p=num(r.get('O')), c=num(r.get('Q')),
                f=num(r.get('R')), fib=num(r.get('AA')),
                source='ciqual', ciqual=code, ciqualName=' '.join(r['H'].split()))
    if piece:
        item['gramsPerUnit'] = piece
    assert item['kcal'] is not None and item['p'] is not None, fid
    if any(fid == x[0] for x in EXTRA):
        item['extra'] = True
    result.append(item)
# Absent de CIQUAL : valeurs indicatives, à remplacer par celles de l'étiquette.
result.append(dict(id='whey', name='Whey vanille (facultative)', unit='g', aisle='Compléments',
                   family='whey', kcal=387, p=77, c=7.7, f=5.7, fib=None, source='a-verifier'))
for item in result:
    item['tags'] = [tag for tag, ids in TAGS.items() if item['id'] in ids.split()]
with open('src/data/foods.json', 'w', encoding='utf-8') as fh:
    json.dump(result, fh, ensure_ascii=False, indent=1)
for i in result:
    if i.get('extra'):
        print(i['id'], i['kcal'], i['p'], i['c'], i['f'], i['fib'])

# Table complète, publiée avec le site : le coach y cherche les aliments décrits dans le journal.
# Le classeur anglais donne les valeurs ; le fichier XML officiel alim_*.xml donne les noms français.
if len(sys.argv) > 2:
    with open(sys.argv[2], encoding='utf-8-sig') as fh:
        french = dict(re.findall(r'<alim_code>\s*(\d+)\s*</alim_code>\s*<alim_nom_fr>\s*(.*?)\s*</alim_nom_fr>', fh.read(), re.S))
    full = []
    for code, r in table.items():
        if code not in french:
            continue
        values = [num(r.get(col)) for col in ('K', 'O', 'Q', 'R', 'AA')]
        if values[0] is not None and values[1] is not None:
            full.append([code, html.unescape(' '.join(french[code].split()))] + values)
    with open('public/ciqual.json', 'w', encoding='utf-8') as out:
        json.dump(full, out, ensure_ascii=False, separators=(',', ':'))
    print('public/ciqual.json :', len(full), 'aliments')
