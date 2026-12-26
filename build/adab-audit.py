import json, re
from collections import Counter

h = open('adab-ar.html', encoding='utf-8').read()
DATA = json.loads(re.search(r'const DATA = (\[.*?\]);\n', h, re.S).group(1))
tot = sorted(((sum(len(a['w']) for a in [x]) if False else len(x['w']), x['n']) for x in DATA), reverse=True)
print('== top 5 after strict matching ==')
for n, name in tot[:5]:
    a = next(x for x in DATA if x['n'] == name)
    c = Counter(w[3] for w in a['w'])
    print('  %-22s total=%3d  %s' % (name, n, dict(c)))
print()
print('== sample of طه حسين متفرقات titles ==')
a = next(x for x in DATA if x['n'] == 'طه حسين')
ws = [w for w in a['w'] if w[3] == 'متفرقات'][:10]
for w in ws:
    print('   -', (w[1] or '')[:75])
