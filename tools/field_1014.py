import gzip, json, collections, re

p = '/downloads/alfihrist/data/isced/1014.json.gz'
with gzip.open(p, 'rt', encoding='utf-8') as f:
    rows = json.load(f)
print('rows', len(rows))
print('sample0', json.dumps(rows[0], ensure_ascii=False)[:400])
lens = collections.Counter(len(r) for r in rows)
print('row lengths', lens)
kinds = collections.Counter(r[0] for r in rows)
print('kinds', kinds)

def is_ar(s):
    return bool(re.search(r'[\u0600-\u06FF]', str(s or '')))

# افترض: [kind, id, title, venue, author, year, ?, url]
has_file = sum(1 for r in rows if len(r) > 7 and str(r[7]).startswith('http'))
print('with url at idx7', has_file)
lang = collections.Counter()
for r in rows:
    lang[(r[0], 'ar' if is_ar(r[2]) else 'en')] += 1
print('lang by kind', dict(lang))
venues = collections.Counter(str(r[3]) for r in rows if r[0] == 'a')
print('top journals', venues.most_common(8))
unis = collections.Counter(str(r[3]) for r in rows if r[0] == 't')
print('top unis', unis.most_common(5))
print('examples:')
for r in rows[:3]:
    print('  -', r[0], r[2][:90], '|', r[3][:40], '|', r[5], '|', (r[7] or '')[:60])
