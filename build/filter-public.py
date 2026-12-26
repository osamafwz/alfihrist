#!/usr/bin/env python3
"""يستثني من النسخة المنشورة السجلات اللي ملهاش ملف PDF كامل ولا مستخلص.
الماستر محفوظ في data/master/ — ده بيشتغل على النسخة اللي الموقع بيقراها.
"""
import gzip, json, os, hashlib, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BK = os.path.join(ROOT, 'data', 'books')
WS = re.compile(r'\s+')

def shard_of(i):
    return hashlib.md5(i.encode('utf-8')).hexdigest()[:2]

def filter_books():
    master = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
    src = master if os.path.exists(master) else os.path.join(BK, 'books.jsonl.gz')
    recs = {}
    with gzip.open(src, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            shamela = str(r[0]).startswith('shamela-')
            if (len(r) > 10 and (r[10] or r[11])) or shamela:
                recs[r[0]] = r
    tmp = os.path.join(BK, 'books.jsonl.gz.tmp')
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for i in sorted(recs):
            f.write(json.dumps(recs[i], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, os.path.join(BK, 'books.jsonl.gz'))
    md = os.path.join(BK, 'meta')
    os.makedirs(md, exist_ok=True)
    for n in os.listdir(md):
        os.remove(os.path.join(md, n))
    shards = {}
    for i in sorted(recs):
        shards.setdefault(shard_of(i), []).append(recs[i])
    for s, rows in shards.items():
        json.dump(rows, open(os.path.join(md, s + '.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, separators=(',', ':'))
    prov, lang, years = {}, {}, {}
    with_pdf = 0
    for r in recs.values():
        prov[r[12]] = prov.get(r[12], 0) + 1
        lang[r[6]] = lang.get(r[6], 0) + 1
        y = (r[5] or '')[:4]
        if y.isdigit():
            years[y] = years.get(y, 0) + 1
        if r[10] or r[11]:
            with_pdf += 1
    latest = sorted(recs.values(), key=lambda r: (r[5] or '', r[0]), reverse=True)[:120]
    mf = {'count': len(recs), 'withPdf': with_pdf, 'updated': '2026-12-17',
          'providers': sorted(prov.items(), key=lambda kv: -kv[1]),
          'languages': sorted(lang.items(), key=lambda kv: -kv[1]),
          'years': dict(sorted(years.items())),
          'latest': [[r[0], r[1], r[2], r[5], r[6], r[7], 1 if r[10] else 0, r[12], shard_of(r[0])] for r in latest]}
    json.dump(mf, open(os.path.join(BK, 'manifest.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print('books published', len(recs), 'withPdf', with_pdf)

def filter_theses():
    master = os.path.join(ROOT, 'data', 'master', 'theses.json.gz')
    src = master if os.path.exists(master) else os.path.join(ROOT, 'data', 'theses.json.gz')
    import zlib
    text = gzip.open(src, 'rb').read()
    doc = json.loads(zlib.decompress(text, 16 + zlib.MAX_WBITS).decode('utf-8'))
    recs = [r for r in doc['records'] if (r.get('download') or (r.get('abstract') or '').strip())]
    doc['records'] = recs
    doc['meta'] = {**(doc.get('meta') or {}), 'count': len(recs)}
    out = os.path.join(ROOT, 'data', 'theses.json.gz')
    with gzip.open(out + '.tmp', 'wt', encoding='utf-8', compresslevel=9) as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(out + '.tmp', out)
    print('theses published', len(recs))

if __name__ == '__main__':
    filter_books()
