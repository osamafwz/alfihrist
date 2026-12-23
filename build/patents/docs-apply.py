#!/usr/bin/env python3
"""إضافة حقلي الوثيقة لسجلات البراءات من ملف Espacenet.

    python3 build/patents/docs-apply.py /downloads/eg-patents-documents-*.csv

بيضيف عنصرين في آخر السجل: [14] = source_url (لو has_document=1، وإلا فاضي)،
[15] = عدد الصفحات. ترتيب الشظايا و idmap بيتحفظوا زي ما هما، فمفيش
حاجة تتغير في روابط السجلات.
"""
import csv, gzip, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'patents')
MASTER = os.path.join(BK, 'records.jsonl.gz')
META = os.path.join(BK, 'meta')
MF = os.path.join(BK, 'manifest.json')


def main(paths):
    docs = {}
    for p in paths:
        for r in csv.DictReader(open(p, encoding='utf-8')):
            num = (r.get('patent_number') or '').strip()
            if not num:
                continue
            if r.get('has_document') == '1':
                docs[num] = ((r.get('source_url') or '').strip(), (r.get('pages') or '').strip())
    print('csv with document:', len(docs), flush=True)

    rows = {}
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line:
                r = json.loads(line)
                rows[r[0]] = r

    matched = withdoc = 0
    for k, r in rows.items():
        while len(r) < 16:
            r.append('')
        if k in docs:
            matched += 1
            r[14], r[15] = docs[k]
            if r[14]:
                withdoc += 1
        else:
            r[14], r[15] = '', ''

    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as o:
        for k in sorted(rows):
            o.write(json.dumps(rows[k], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, MASTER)

    # الشظايا: نفس الترتيب، السجلات متبدّلة في مكانها
    # الشظايا ممكن تكون .json أو .json.gz (postbuild بيضغطها) — الاتنين بيتعاملوا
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

    # manifest: حدّث سجلات latest بس
    if os.path.exists(MF):
        mf = json.load(open(MF, encoding='utf-8'))
        if isinstance(mf.get('latest'), list):
            mf['latest'] = [rows.get(r[0], r) if isinstance(r, list) else r for r in mf['latest']]
        mf['withDocument'] = withdoc
        json.dump(mf, open(MF, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    print(json.dumps({'records': len(rows), 'matched': matched, 'withDocument': withdoc},
                     ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1:])
