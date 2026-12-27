import csv, re, collections

NUM = re.compile(r'/etds/(\d+)')
rows = list(csv.DictReader(open('/downloads/batch01_auc_law_complete-0c0c8562.csv', encoding='utf-8-sig')))
dom = collections.Counter()
bad = []
seen = collections.Counter()
for r in rows:
    url = (r.get('رابط صفحة السجل') or '').strip()
    pdf = (r.get('رابط PDF الكامل') or '').strip()
    m = NUM.search(url)
    d = url.split('/')[2] if '://' in url else ('EMPTY' if not url else url[:30])
    dom[d] += 1
    if not m:
        bad.append(('nourl', url[:70], pdf[:60]))
    elif not pdf:
        bad.append(('nopdf', url[:70], ''))
    else:
        seen['auce-' + m.group(1)] += 1
print('rows', len(rows))
print('domains', dom.most_common(8))
print('unique_etds', len(seen), 'dup_rows', sum(v - 1 for v in seen.values()))
print('bad', len(bad))
for b in bad[:6]:
    print(b)
