import json, re

gens = ['روايه', 'مسرح', 'فكر', 'شعر', 'مذكرات', 'متفرقات']

def load(p):
    h = open(p, encoding='utf-8').read()
    m = re.search(r'const DATA = (\[.*?\]);\n', h, re.S)
    return json.loads(m.group(1))

for f, label in (('adab-ar.html', 'الأدب العربي'), ('adab-world.html', 'الأدب العالمي')):
    d = load(f)
    print('===', label, '===')
    for g in gens:
        names = [a for a in d if any(w[3] == g for w in a['w'])]
        works = sum(1 for a in d for w in a['w'] if w[3] == g)
        top = sorted(names, key=lambda a: -sum(1 for w in a['w'] if w[3] == g))[:3]
        print('%-8s authors=%3d works=%5d  top: %s' % (
            g, len(names), works,
            ' · '.join('%s(%d)' % (a['n'], sum(1 for w in a['w'] if w[3] == g)) for a in top)))

ar = load('adab-ar.html')
print('Aqad in فكر:', any(a['n'] == 'عباس محمود العقاد' and any(w[3] == 'فكر' for w in a['w']) for a in ar))
print('Naguib in شعر:', any(a['n'] == 'نجيب محفوظ' and any(w[3] == 'شعر' for w in a['w']) for a in ar))
print('Aqad works by genre:', {g: sum(1 for w in next(a for a in ar if a['n'] == 'عباس محمود العقاد')['w'] if w[3] == g) for g in gens})
