#!/usr/bin/env python3
"""إثراء سجلات موجودة من كتالوج نور (بدون إضافة صفوف وبدون لمس ملفات نور).

المبدأ: صف نور بيتطابق مع سجل موجود بنفس (العنوان، المؤلف) وعنده رابط ملف شغال.
بنملأ الحقول الفاضية بس — مش بنكتب فوق أي قيمة موجودة، ومش بنضيف رابط ملف من نور
(أمر المولى: ممنوع نلمس ملفات نور).

الحقول: 3 الناشر · 5 التاريخ (سنة) · 6 اللغة · 7 الصفحات · 8 الموضوع (اختياري بـ--with-subject)

Usage:
  python3 build/books/noor-enrich.py --csv /downloads/noor_x.csv [--dry-run] [--with-subject]
"""
import argparse, csv, gzip, json, os, re, unicodedata
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
META = os.path.join(BK, 'meta')
MANIFEST = os.path.join(BK, 'manifest.json')
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')

MONTHS = {'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'مايو': 5, 'يونيو': 6,
          'يوليو': 7, 'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10,
          'نوفمبر': 11, 'ديسمبر': 12}


def norm(s):
    s = unicodedata.normalize('NFKC', s or '')
    s = re.sub(r'[\u064B-\u0652\u0640]', '', s)
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'\s+', ' ', s).strip().lower()


def year_of(s):
    """'01 يناير 2016' أو '2016-01-01' أو '2016' → '2016'، وإلا فاضي."""
    s = (s or '').strip()
    m = re.search(r'(1[5-9]\d{2}|20\d{2})', s)
    return m.group(1) if m else ''


def shard_of(i):
    import hashlib
    return hashlib.md5(i.encode('utf-8')).hexdigest()[:2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', required=True)
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--with-subject', action='store_true')
    a = ap.parse_args()

    # 1) الماستر مفهرس بـ(عنوان، مؤلف)
    idx = defaultdict(list)
    recs = {}
    for line in gzip.open(MASTER, 'rt', encoding='utf-8'):
        line = line.strip()
        if not line:
            continue
        r = json.loads(line)
        recs[r[0]] = r
        idx[(norm(r[1]), norm(r[2]))].append(r)

    rows = list(csv.DictReader(open(a.csv, encoding='utf-8-sig')))
    touched = {}          # id -> {idx: value}
    matched = unmatched = ambig = 0
    seen = set()
    for r in rows:
        k = (norm(r.get('العنوان')), norm(r.get('المؤلف')))
        if not k[0]:
            continue
        if k in seen:
            continue
        seen.add(k)
        cands = [c for c in idx.get(k, []) if len(c) > 10 and (c[10] or c[11])]
        if not cands:
            unmatched += 1
            continue
        if len(cands) > 1:
            ambig += 1
        c = cands[0]
        matched += 1
        want = {}
        if not (c[3] or '').strip() and r.get('الناشر', '').strip():
            want[3] = r['الناشر'].strip()[:300]
        y = year_of(r.get('تاريخ الإصدار'))
        if not (c[5] or '').strip() and y:
            want[5] = y
        if not (c[6] or '').strip() and r.get('اللغة', '').strip():
            want[6] = r['اللغة'].strip()[:40]
        pg = (r.get('عدد الصفحات') or '').strip()
        if not (c[7] or '').strip() and pg.isdigit() and int(pg) > 0:
            want[7] = pg
        if a.with_subject and not (c[8] or '').strip() and r.get('القسم الفرعي (تصنيف نور)', '').strip():
            want[8] = r['القسم الفرعي (تصنيف نور)'].strip()[:500]
        if want:
            touched[c[0]] = want

    fields = defaultdict(int)
    for w in touched.values():
        for i in w:
            fields[i] += 1
    print(json.dumps({'rows': len(rows), 'matched': matched, 'unmatched': unmatched,
                      'ambiguous_multi': ambig, 'records_to_enrich': len(touched),
                      'by_field': {'publisher': fields[3], 'date': fields[5], 'language': fields[6],
                                   'pages': fields[7], 'subject': fields[8]}}, ensure_ascii=False))

    if a.dry_run or not touched:
        print('dry-run: مفيش كتابة')
        return 0

    # 2) الماستر
    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for rid in sorted(recs):
            r = recs[rid]
            w = touched.get(rid)
            if w:
                for i, v in w.items():
                    if i < len(r):
                        r[i] = v
                    else:
                        r.extend([''] * (i - len(r)) + [v])
            f.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, MASTER)

    # 3) الشرائح المتأثرة بس
    shards = defaultdict(list)
    for rid in touched:
        shards[shard_of(rid)].append(rid)
    fixed = 0
    for s, ids in shards.items():
        p = os.path.join(META, s + '.json')
        if not os.path.exists(p):
            continue
        rows_s = json.load(open(p, encoding='utf-8'))
        for r in rows_s:
            if isinstance(r, list) and r and r[0] in touched:
                for i, v in touched[r[0]].items():
                    if i < len(r):
                        r[i] = v
                    else:
                        r.extend([''] * (i - len(r)) + [v])
                fixed += 1
        json.dump(rows_s, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('shards: %d ملف · %d سجل' % (len(shards), fixed))

    # 4) المانيفست: السنوات + withPdf (التاريخ بيتغيّر)
    years, with_pdf = {}, 0
    for r in recs.values():
        y = (r[5] or '')[:4]
        if y.isdigit():
            years[y] = years.get(y, 0) + 1
        if (r[10] or r[11]):
            with_pdf += 1
    mf = json.load(open(MANIFEST, encoding='utf-8'))
    mf['years'] = dict(sorted(years.items()))
    mf['withPdf'] = with_pdf
    json.dump(mf, open(MANIFEST, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('manifest: years %d · withPdf %d' % (len(years), with_pdf))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
