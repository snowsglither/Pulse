"""Génère src/data/foods.json depuis la table CIQUAL 2025 (ANSES, CC BY 4.0).
Usage : python -I scripts/build-foods.py <Table Ciqual 2025_ENG.xlsx>
Source : https://zenodo.org/records/17550133"""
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
for fid, code, name, unit, aisle, family, piece in FOODS:
    r = table[code]
    item = dict(id=fid, name=name, unit=unit, aisle=aisle, family=family,
                kcal=num(r.get('K')), p=num(r.get('O')), c=num(r.get('Q')),
                f=num(r.get('R')), fib=num(r.get('AA')),
                source='ciqual', ciqual=code, ciqualName=' '.join(r['H'].split()))
    if piece:
        item['gramsPerUnit'] = piece
    assert item['kcal'] is not None and item['p'] is not None, fid
    result.append(item)
# Absent de CIQUAL : valeurs indicatives, à remplacer par celles de l'étiquette.
result.append(dict(id='whey', name='Whey vanille (facultative)', unit='g', aisle='Compléments',
                   family='whey', kcal=387, p=77, c=7.7, f=5.7, fib=None, source='a-verifier'))
with open('src/data/foods.json', 'w', encoding='utf-8') as fh:
    json.dump(result, fh, ensure_ascii=False, indent=1)
for i in result:
    print(i['id'], i['kcal'], i['p'], i['c'], i['f'], i['fib'])
