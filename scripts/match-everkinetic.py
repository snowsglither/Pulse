import json, re, sys, glob, os, unicodedata
root, lib = sys.argv[1], sys.argv[2]
def key(s):
    w = re.findall(r'[a-z0-9]+', s.lower().replace('-', ' '))
    drop = {'the','a','an','with','on','of','using'}
    syn = {'dumbbells':'dumbbell','barbells':'barbell','kettlebells':'kettlebell','ups':'up','pushup':'push up','pullup':'pull up','chinup':'chin up','situp':'sit up','db':'dumbbell','bb':'barbell'}
    out = []
    for x in w:
        x = syn.get(x, x)
        for y in x.split():
            if y in drop: continue
            out.append(y[:-1] if len(y) > 3 and y.endswith('s') and not y.endswith('ss') and y != 'biceps' and y != 'triceps' else y)
    return frozenset(out)
ek = {}
for f in glob.glob(os.path.join(root, 'src/exercises/*/*.json')):
    d = json.load(open(f, encoding='utf-8'))
    n = os.path.basename(f)[:4]
    pics = [os.path.join(root, f'dist/png/{n}-{p}.png') for p in ('relaxation', 'tension')]
    if all(os.path.exists(p) for p in pics):
        for t in (d.get('title') or '', d.get('name') or ''):
            if t: ek.setdefault(key(t), (n, d.get('title') or d.get('name'), pics))
entries = json.load(open(lib, encoding='utf-8'))
hits = []
for e in entries:
    if e['img']: continue
    for name in [e['en'], e['n'], *e['alt']]:
        k = key(name)
        if k and k in ek:
            hits.append((e['id'], e['en'], *ek[k])); break
json.dump(hits, open(os.path.join(os.path.dirname(root), 'hits.json'), 'w'))
print(len(ek), 'titres ;', len(hits), 'correspondances exactes')
for h in hits[:20]: print(h[0], '|', h[1], '->', h[3])
