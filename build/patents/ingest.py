#!/usr/bin/env python3
"""يدمج دفعات براءات Google Patents في data/patents (ماسترفايل + شرائح ميتاداتا + فهرس بحث)."""
import gzip, json, os, re, sys, unicodedata, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'patents')
MASTER = os.path.join(BK, 'records.jsonl.gz')
META = os.path.join(BK, 'meta')
IX = os.path.join(BK, 'ix')
FIELDS = ['id', 'title', 'inventors', 'assignee', 'pubdate', 'priority', 'filing',
          'language', 'abstract', 'ipc', 'url', 'pdf', 'source', 'country',
          'doc_url', 'doc_pages']

DIACRITICS = re.compile('[\u064b-\u0652\u0670\u0640\u06d6-\u06ed\u08f0-\u08ff]')
MAP = {'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا', 'ۀ': 'ه', 'ة': 'ه',
       'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'گ': 'ك', 'پ': 'ب', 'چ': 'ج', 'ڤ': 'ف', 'ژ': 'ز'}
STOP = set('the a an of and or in on for to with by from at as is are was were be been that this these those it its not no but if then than into about over under we you they he she i do does did has have had will would can could should may might must also more most other such only own same so too very s t just don now'.split())
WORD = re.compile(r'[^\W_]+', re.U)


def norm(s):
    if not s:
        return ''
    t = unicodedata.normalize('NFKC', str(s))
    t = DIACRITICS.sub('', t)
    t = ''.join(MAP.get(c, c) for c in t)
    t = unicodedata.normalize('NFD', t)
    t = ''.join(c for c in t if not unicodedata.combining(c))
    return unicodedata.normalize('NFC', t).lower()


def tokens(text):
    for raw in WORD.findall(norm(text)):
        if len(raw) >= 2 and raw not in STOP:
            yield raw


def row_of(r):
    return [r.get('publication_number', ''), r.get('title', ''), r.get('inventors', ''),
            r.get('assignee', ''), r.get('publication_date', ''), r.get('priority_date', ''),
            r.get('filing_date', ''), r.get('language', ''), r.get('abstract', ''),
            r.get('ipc', ''), r.get('record_url', ''), r.get('pdf', ''),
            r.get('source', 'Google Patents'), r.get('country', '')]


def main(paths):
    rows = {}
    if os.path.exists(MASTER):
        with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if line:
                    r = json.loads(line)
                    rows[r[0]] = r
    added = 0
    for p in paths:
        data = json.load(open(p, encoding='utf-8'))
        for rec in data:
            row = row_of(rec)
            if not row[0]:
                continue
            if row[0] not in rows:
                added += 1
            else:
                # حقول الوثيقة (14، 15) بتيجي من build/patents/docs-apply.py — متتمسحش
                prev = rows[row[0]]
                if len(prev) > 14:
                    row = row + list(prev[14:16])
            rows[row[0]] = row
    os.makedirs(META, exist_ok=True)
    os.makedirs(IX, exist_ok=True)
    with gzip.open(MASTER, 'wt', encoding='utf-8') as o:
        for k in sorted(rows):
            o.write(json.dumps(rows[k], ensure_ascii=False, separators=(',', ':')) + '\n')

    # meta shards (256) by md5 prefix of id
    shards = {}
    for k, r in rows.items():
        s = hashlib.md5(k.encode()).hexdigest()[:2]
        shards.setdefault(s, []).append(r)
    for n in os.listdir(META):
        os.remove(os.path.join(META, n))
    for s, lst in shards.items():
        json.dump(lst, open(os.path.join(META, s + '.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, separators=(',', ':'))

    # search index
    for n in os.listdir(IX):
        os.remove(os.path.join(IX, n))
    post = {}
    for k, r in rows.items():
        s = hashlib.md5(k.encode()).hexdigest()[:2]
        idx = [x[0] for x in shards[s]].index(k) if False else None
    # rebuild with stable indexes
    idx_of = {}
    for s, lst in shards.items():
        for i, r in enumerate(lst):
            idx_of[r[0]] = (s, i)
    for k, r in rows.items():
        s, i = idx_of[k]
        seen = {}
        for t in tokens(r[1]):
            seen[t] = 8
        for t in tokens(r[2]):
            seen.setdefault(t, 3)
        for t in tokens(r[3]):
            seen.setdefault(t, 2)
        for t in tokens(r[8]):
            seen.setdefault(t, 1)
        for tok, w in seen.items():
            key = tok if len(tok) <= 2 else tok[:2]
            post.setdefault(key, {}).setdefault(tok, []).append([s, i, w])
    for key, body in post.items():
        fn = '_'.join(format(ord(c), 'x') for c in key) + '.json'
        json.dump(body, open(os.path.join(IX, fn), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    with_abs = sum(1 for r in rows.values() if r[8])
    mf = {'count': len(rows), 'added': added, 'withAbstract': with_abs, 'files': len(post),
          'split': [], 'updated': '2026-12-14',
          'languages': sorted({r[7] for r in rows.values() if r[7]}),
          'latest': [rows[k] for k in sorted(rows)[:120]]}
    json.dump(mf, open(os.path.join(BK, 'manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({k: idx_of[k] for k in idx_of}, open(os.path.join(BK, 'idmap.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(json.dumps({'count': mf['count'], 'added': added, 'withAbstract': with_abs, 'ixFiles': len(post)}, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1:])
