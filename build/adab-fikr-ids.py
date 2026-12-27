import json, re

h = open('adab-ar.html', encoding='utf-8').read()
DATA = json.loads(re.search(r'const DATA = (\[.*?\]);\n', h, re.S).group(1))
want = {'يوسف إدريس', 'محمد حسين هيكل', 'أحمد شوقي', 'نزار قباني', 'محمود درويش', 'المتنبي'}
for a in DATA:
    if a['n'] not in want:
        continue
    ws = [w for w in a['w'] if w[3] == 'فكر']
    if not ws:
        continue
    print('##', a['n'])
    for w in ws:
        print('  %-42s %s' % (w[0], (w[1] or '')[:70]))
