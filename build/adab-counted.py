import json, re
from collections import Counter

h = open('adab-ar.html', encoding='utf-8').read()
DATA = json.loads(re.search(r'const DATA = (\[.*?\]);\n', h, re.S).group(1))
print('%-22s %6s %6s' % ('author', 'counted', 'total'))
for a in sorted(DATA, key=lambda x: -sum(1 for w in x['w'] if (w[4] or 0) >= 30))[:8]:
    cnt = sum(1 for w in a['w'] if (w[4] or 0) >= 30)
    print('%-22s %6d %6d' % (a['n'], cnt, len(a['w'])))
print()
for name in ('طه حسين', 'نجيب محفوظ', 'عباس محمود العقاد'):
    a = next((x for x in DATA if x['n'] == name), None)
    if not a:
        continue
    c = Counter(w[3] for w in a['w'] if (w[4] or 0) >= 30)
    print(name, 'counted by section:', dict(c))
