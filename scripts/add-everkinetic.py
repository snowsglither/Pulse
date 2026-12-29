"""Ajoute à la bibliothèque les dessins Everkinetic (CC BY-SA 4.0) vérifiés à l'œil.
Usage : match-everkinetic.py <dépôt everkinetic/data> public/library.json   (écrit hits.json à côté du dépôt)
        add-everkinetic.py <hits.json>                                      (depuis la racine du projet)"""
import json, sys
from PIL import Image

# Écartés à la vérification visuelle : jambes hors cadre, matériel absent du dessin ou position différente.
REJECTED = {1, 20, 24, 25, 47, 52, 53, 57, 58, 62, 76, 111}
hits = json.load(open(sys.argv[1], encoding='utf-8'))
library = json.load(open('public/library.json', encoding='utf-8'))
by_id = {e['id']: e for e in library}
added = 0
for index, (ident, _, number, _, pictures) in enumerate(hits):
    entry = by_id.get(ident)
    if index in REJECTED or not entry or entry['img']:
        continue
    for step, path in enumerate(pictures, 1):
        image = Image.open(path).convert('RGBA')
        flat = Image.new('RGBA', image.size, 'white')
        flat.alpha_composite(image)
        flat = flat.convert('RGB')
        flat.thumbnail((440, 440))
        name = f'ek{number}-{step}.webp'
        flat.save(f'public/img/lib/{name}', quality=72)
        entry['img'].append({'f': name, 'by': 'Everkinetic (dessin, recadré sur fond blanc)', 'lic': 'CC BY-SA 4.0'})
    added += 1
json.dump(library, open('public/library.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(added, 'fiches illustrées ajoutées ;', sum(bool(e['img']) for e in library), 'au total')
