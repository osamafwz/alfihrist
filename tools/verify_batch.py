import json, glob, sys

want = ['mandumah-195807', 'mandumah-9197', 'auce-retro-2359', 'auce-2848']
found = {}
for f in glob.glob('/downloads/alfihrist/data/rec/*.json'):
    d = json.load(open(f))
    for k in want:
        if k in d:
            found[k] = d[k]
for k in want:
    v = found.get(k)
    if not v:
        print(k, 'NOT FOUND')
        continue
    print(k, '| title:', (v[0] or '')[:45], '| uni:', v[5], '| yr:', v[6], '| deg:', v[7],
          '| src:', v[13], '| file:', (v[15] or 'NONE')[:70])
st = json.load(open('/downloads/alfihrist/data/stats.json'))
gt = json.load(open('/downloads/alfihrist/data/grand_total.json'))
m = json.load(open('/downloads/alfihrist/data/art/manifest.json'))
print('theses', st['total'], 'unis', st['universities'], 'articles', m['count'], 'grand', gt['total'])
