import json, collections

BASE = '/downloads/alfihrist'
d = json.load(open(BASE + '/data/isced.json', encoding='utf-8'))
tax = d['taxonomy']
counts = d['counts']

broad = tax['broad']  # code -> label
fam_names = {'theses': 'الرسائل', 'books': 'الكتب', 'articles': 'المقالات'}

table = {}
for fam, c in counts.items():
    by = c.get('by_code') or {}
    agg = collections.Counter()
    for code, n in by.items():
        if not code:
            agg['__unc__'] += n
        else:
            agg[code[:2]] += n
    table[fam] = agg

print('== إجمالي/مصنّف لكل عائلة ==')
grand_total = grand_class = 0
for fam, c in counts.items():
    tot = c.get('total', 0)
    cls = c.get('classified', 0)
    grand_total += tot
    grand_class += cls
    print(f'{fam_names.get(fam, fam)}: إجمالي {tot:,} · مصنّف {cls:,} · غير مصنّف {tot-cls:,}')
print(f'الإجمالي: {grand_total:,} · مصنّف {grand_class:,} · غير مصنّف {grand_total-grand_class:,}')

print('\n== لكل مجال (broad) ==')
rows = []
for code, label in sorted(broad.items()):
    t = table.get('theses', collections.Counter()).get(code, 0)
    b = table.get('books', collections.Counter()).get(code, 0)
    a = table.get('articles', collections.Counter()).get(code, 0)
    rows.append((code, label, t, b, a, t + b + a))
rows.sort(key=lambda r: -r[5])
print('| الكود | المجال | الرسائل | الكتب | المقالات | الإجمالي |')
print('|---|---|---|---|---|---|')
for code, label, t, b, a, s in rows:
    print(f'| {code} | {label} | {t:,} | {b:,} | {a:,} | {s:,} |')
tot_all = sum(r[5] for r in rows)
print('مجموع المجالات:', f'{tot_all:,}')
for fam in ('theses', 'books', 'articles'):
    print(fam, 'غير مصنّف:', f'{table.get(fam, collections.Counter()).get("__unc__", 0):,}')
