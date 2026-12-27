import json, re

h = open('adab-ar.html', encoding='utf-8').read()
DATA = json.loads(re.search(r'const DATA = (\[.*?\]);\n', h, re.S).group(1))
tot = sum(len(a['w']) for a in DATA)
known = sum(1 for a in DATA for w in a['w'] if (w[4] or 0) > 0)
ge30 = sum(1 for a in DATA for w in a['w'] if (w[4] or 0) >= 30)
zero = tot - known
print('total works', tot, 'with pages known', known, 'pages>=30', ge30, 'pages unknown', zero)
print('share unknown %.0f%%' % (100.0 * zero / max(1, tot)))
for name in ('نجيب محفوظ', 'طه حسين'):
    a = next(x for x in DATA if x['n'] == name)
    k = sum(1 for w in a['w'] if (w[4] or 0) > 0)
    g = sum(1 for w in a['w'] if (w[4] or 0) >= 30)
    print(name, 'works', len(a['w']), 'pages known', k, '>=30', g)
