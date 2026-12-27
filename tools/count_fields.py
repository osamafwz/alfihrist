import gzip, json, glob, os, collections

BASE = '/downloads/alfihrist'
fs = sorted(glob.glob(BASE + '/data/isced/*.json.gz'))
rows = []
for f in fs:
    code = os.path.basename(f).split('.')[0]
    try:
        with gzip.open(f, 'rt', encoding='utf-8') as fh:
            d = json.load(fh)
    except Exception as e:
        print('ERR', code, e)
        continue
    kinds = collections.Counter(x[0] for x in d if x)
    rows.append((code, len(d), dict(kinds)))

rows.sort(key=lambda r: -r[1])
total = sum(r[1] for r in rows)
print('codes', len(rows), 'total records across codes', total)
for code, n, k in rows:
    print(code, n, k)

# خريطة الأسماء
names = {}
p = BASE + '/data/isced.json'
if os.path.exists(p):
    try:
        m = json.load(open(p, encoding='utf-8'))
        if isinstance(m, dict):
            names = m
        print('isced.json keys', list(m)[:10] if isinstance(m, dict) else type(m))
    except Exception as e:
        print('isced.json err', e)
json.dump({'rows': rows, 'total': total, 'names': names}, open('/tmp/isced_counts.json', 'w'), ensure_ascii=False)
