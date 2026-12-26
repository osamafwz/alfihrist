import json, re

def norm(s):
    s = str(s or '')
    s = re.sub(r'[\u064b-\u0652\u0670\u0640]', '', s)
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ٱ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'\s+', ' ', s).strip()

h = open('adab-ar.html', encoding='utf-8').read()
DATA = json.loads(re.search(r'const DATA = (\[.*?\]);\n', h, re.S).group(1))
print('authors', len(DATA), 'total works', sum(len(a['w']) for a in DATA))

q = norm('الأيام')
hits = []
for a in DATA:
    if q in norm(a['n']):
        hits.append((a['n'], 'NAME'))
        continue
    m = [w[1] for w in a['w'] if q in norm(w[1])]
    if m:
        hits.append((a['n'], m[:2]))
for n, m in hits[:8]:
    print(' ', n, '->', m)

for name in ('نجيب محفوظ', 'طه حسين', 'جبران خليل جبران', 'المتنبي'):
    a = next((x for x in DATA if x['n'] == name), None)
    if a:
        from collections import Counter
        c = Counter(w[3] for w in a['w'])
        print(name, 'works', len(a['w']), dict(c))
