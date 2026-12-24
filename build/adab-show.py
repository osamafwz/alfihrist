import json, re, sys

h = open('adab-ar.html', encoding='utf-8').read()
DATA = json.loads(re.search(r'const DATA = (\[.*?\]);\n', h, re.S).group(1))
want = sys.argv[1] if len(sys.argv) > 1 else 'شعر'
authors = sys.argv[2:] if len(sys.argv) > 2 else None

for a in DATA:
    if authors and a['n'] not in authors:
        continue
    ws = [w for w in a['w'] if w[3] == want]
    if not ws:
        continue
    print('##', a['n'], len(ws))
    for w in ws[:8]:
        print('   -', (w[1] or '')[:90], '|', w[2])
