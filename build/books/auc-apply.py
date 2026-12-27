#!/usr/bin/env python3
"""مزامنة حالة ملفات AUC من ملف التحقق التراكمي.

    python3 build/books/auc-apply.py /downloads/auc_all_verified-*.csv

verified=pdf   → pdf_lo = file_url، file_kind = ''
verified=image → pdf_lo = file_url، file_kind = 'images'
غير كده        → pdf_lo = ''، file_kind = ''
"""
import csv, gzip, json, os, sys, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
MASTER = os.path.join(BK, 'books.jsonl.gz')
META = os.path.join(BK, 'meta')


def shard_of(i):
    return hashlib.md5(i.encode('utf-8')).hexdigest()[:2]


def main(path):
    vmap = {}
    for r in csv.DictReader(open(path, encoding='utf-8')):
        i = 'auc-%s-%s' % ((r.get('collection_alias') or '').strip(), (r.get('item_id') or '').strip())
        v = (r.get('verified') or '').strip().lower()
        url = (r.get('file_url') or '').strip()
        if v == 'pdf':
            vmap[i] = (url, '')
        elif v == 'image':
            vmap[i] = (url, 'images')
        else:
            vmap[i] = ('', '')

    rows = {}
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line:
                r = json.loads(line)
                rows[r[0]] = r

    changed = matched = 0
    for k, r in rows.items():
        if k not in vmap:
            continue
        matched += 1
        pdf, kind = vmap[k]
        while len(r) < 15:
            r.append('')
        if r[10] != pdf or r[14] != kind:
            r[10] = pdf
            r[11] = ''
            r[14] = kind
            changed += 1

    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for k in sorted(rows):
            f.write(json.dumps(rows[k], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, MASTER)

    for fn in os.listdir(META):
        if not (fn.endswith('.json') or fn.endswith('.json.gz')):
            continue
        p = os.path.join(META, fn)
        gz = fn.endswith('.gz')
        with (gzip.open(p, 'rt', encoding='utf-8') if gz else open(p, encoding='utf-8')) as f:
            lst = json.load(f)
        out = [rows.get(r[0], r) for r in lst]
        if gz:
            with gzip.open(p, 'wt', encoding='utf-8') as f:
                json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(out, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    with_pdf = sum(1 for r in rows.values() if len(r) > 10 and r[10])

    mf_p = os.path.join(BK, 'manifest.json')
    if os.path.exists(mf_p):
        mf = json.load(open(mf_p, encoding='utf-8'))
        mf['withPdf'] = with_pdf
        json.dump(mf, open(mf_p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps({'csv': len(vmap), 'matched': matched, 'changed': changed,
                      'withPdf': with_pdf, 'records': len(rows)}, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1])
