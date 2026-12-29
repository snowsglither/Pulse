"""Bibliothèque d'exercices publiée avec le site.
Usage : python -I scripts/build-library.py <wger.json> <free-exercise-db.json>
- wger.de/api/v2/exerciseinfo : textes et images CC BY-SA, attribution par élément.
- yuhonas/free-exercise-db (commit a304abf) : textes dans le domaine public (Unlicense). Ses images sont d'origine
  incertaine : elles ne sont pas reprises.
"""
import html, io, json, os, re, sys, time, unicodedata, urllib.request
from PIL import Image

WGER_M = {'Anterior deltoid': 'epaules', 'Biceps brachii': 'biceps', 'Brachialis': 'biceps', 'Biceps femoris': 'ischios',
          'Gastrocnemius': 'mollets', 'Soleus': 'mollets', 'Gluteus maximus': 'fessiers', 'Latissimus dorsi': 'dos',
          'Obliquus externus abdominis': 'obliques', 'Pectoralis major': 'pectoraux', 'Quadriceps femoris': 'quadriceps',
          'Rectus abdominis': 'abdos', 'Serratus anterior': 'pectoraux', 'Trapezius': 'dos', 'Triceps brachii': 'triceps'}
WGER_C = {'Abs': 'abdos', 'Arms': 'biceps', 'Back': 'dos', 'Calves': 'mollets', 'Cardio': 'quadriceps', 'Chest': 'pectoraux', 'Legs': 'quadriceps', 'Shoulders': 'epaules'}
WGER_E = {'Barbell': 'barre', 'SZ-Bar': 'barre', 'Dumbbell': 'halteres', 'Kettlebell': 'kettlebell', 'Pull-up bar': 'traction',
          'Bench': 'banc', 'Incline bench': 'banc', 'Cable machine': 'cable', 'Resistance band': 'elastique', 'Swiss Ball': 'accessoire',
          'Gym mat': None, 'none (bodyweight exercise)': None}
FREE_M = {'abdominals': 'abdos', 'abductors': 'hanches', 'adductors': 'hanches', 'biceps': 'biceps', 'calves': 'mollets', 'chest': 'pectoraux',
          'forearms': 'biceps', 'glutes': 'fessiers', 'hamstrings': 'ischios', 'lats': 'dos', 'lower back': 'lombaires', 'middle back': 'dos',
          'neck': None, 'quadriceps': 'quadriceps', 'shoulders': 'epaules', 'traps': 'dos', 'triceps': 'triceps'}
FREE_E = {'body only': [], None: [], 'barbell': ['barre'], 'e-z curl bar': ['barre'], 'dumbbell': ['halteres'], 'kettlebells': ['kettlebell'],
          'cable': ['cable'], 'machine': ['machine'], 'bands': ['elastique'], 'medicine ball': ['accessoire'], 'exercise ball': ['accessoire'],
          'foam roll': ['accessoire'], 'other': ['autre']}
JUMP = re.compile(r'jump|saut|burpee|sprint|bound|hop\b|plyo|snatch|arrach|épaulé|clean|jerk|muscle.?up', re.I)
LICENCES = {1: 'CC BY-SA 3.0', 2: 'CC BY-SA 4.0', 3: 'CC0 1.0', 4: 'CC BY 4.0'}

def plain(text):
    text = re.sub(r'<(br|/p|/li)[^>]*>', '\n', text or '')
    return re.sub(r'\n{2,}', '\n', html.unescape(re.sub(r'<[^>]+>', ' ', text))).replace('  ', ' ').strip()[:900]

def key(name):
    s = unicodedata.normalize('NFD', name.lower())
    return re.sub(r'[^a-z0-9]', '', s)

def picture(item):
    name = f"w{item['id']}.webp"
    path = os.path.join('public', 'img', 'lib', name)
    if not os.path.exists(path):
        url = item['image']
        assert url.startswith('https://wger.de/media/')
        request = urllib.request.Request(url, headers={'User-Agent': 'PULSE-app/1.0'})
        with urllib.request.urlopen(request, timeout=30) as response:
            image = Image.open(io.BytesIO(response.read()))
        image = image.convert('RGBA')
        flat = Image.new('RGB', image.size, 'white')
        flat.paste(image, mask=image)
        flat.thumbnail((480, 480))
        flat.save(path, 'WEBP', quality=72)
        time.sleep(0.15)
    return name

os.makedirs(os.path.join('public', 'img', 'lib'), exist_ok=True)
with open(sys.argv[1], encoding='utf-8') as fh:
    wger = json.load(fh)['results']
with open(sys.argv[2], encoding='utf-8') as fh:
    free = json.load(fh)
out, seen, failed = [], set(), 0
for e in wger:
    texts = {t['language']: t for t in e['translations']}
    text = texts.get(12) or texts.get(2)
    if not text or not text['name'].strip():
        continue
    category = e['category']['name']
    muscles = list(dict.fromkeys(WGER_M[m['name']] for m in e['muscles'])) or [WGER_C[category]]
    secondary = [m for m in dict.fromkeys(WGER_M[m['name']] for m in e['muscles_secondary']) if m not in muscles]
    gear = sorted({WGER_E.get(q['name'], 'autre') for q in e['equipment']} - {None})
    english = texts.get(2, {}).get('name', '')
    names = f"{text['name']} {english}"
    images = []
    for i in sorted(e['images'], key=lambda i: not i['is_main'])[:2]:
        if i['is_ai_generated'] or not i['license_author'] or i['license'] not in LICENCES:
            continue
        try:
            images.append({'f': picture(i), 'by': i['license_author'][:60], 'lic': LICENCES[i['license']]})
        except Exception:
            failed += 1
    out.append({'id': f"w{e['id']}", 'n': ' '.join(text['name'].split())[:70], 'en': english[:70], 'alt': [a['alias'] for a in text.get('aliases', [])][:4],
                'lang': 'fr' if 12 in texts else 'en', 'm': muscles, 'm2': secondary, 'g': gear,
                'cat': 'cardio' if category == 'Cardio' else 'force', 'imp': bool(JUMP.search(names)), 'adv': bool(JUMP.search(names)),
                'desc': plain(text.get('description', '')), 'img': images, 'src': 'wger', 'by': (e.get('license_author') or 'contributeurs wger')[:60],
                'lic': e['license']['short_name'], 'url': f"https://wger.de/fr/exercise/{e['id']}/view/"})
    seen.update(key(t['name']) for t in e['translations'])
for e in free:
    muscles = [FREE_M[m] for m in e['primaryMuscles'] if FREE_M[m]]
    if not muscles or key(e['name']) in seen:
        continue
    category = e['category']
    heavy = category in ('powerlifting', 'olympic weightlifting', 'strongman', 'plyometrics') or e['level'] == 'expert'
    out.append({'id': f"f{len(out)}", 'n': e['name'][:70], 'en': e['name'][:70], 'alt': [], 'lang': 'en', 'm': list(dict.fromkeys(muscles)),
                'm2': [x for x in dict.fromkeys(FREE_M[m] for m in e['secondaryMuscles']) if x and x not in muscles],
                'g': FREE_E[e['equipment']], 'cat': {'stretching': 'mobilite', 'cardio': 'cardio'}.get(category, 'force'),
                'imp': category == 'plyometrics' or bool(JUMP.search(e['name'])), 'adv': heavy,
                'desc': plain('\n'.join(e['instructions'])), 'img': [], 'src': 'free-exercise-db', 'by': 'free-exercise-db', 'lic': 'Domaine public (Unlicense)',
                'url': 'https://github.com/yuhonas/free-exercise-db'})
    # identifiant stable d'une compilation à l'autre
    out[-1]['id'] = 'f-' + key(e['id'])[:40]
with open(os.path.join('public', 'library.json'), 'w', encoding='utf-8') as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
print(len(out), 'exercices ;', sum(e['lang'] == 'fr' for e in out), 'en français ;', sum(bool(e['img']) for e in out), 'illustrés ;', failed, 'images en échec')
