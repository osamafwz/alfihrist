#!/usr/bin/env python3
"""دمج تكرار الكتب: العنوان المطبَّع + المؤلف (ومعه تنقية بادئة الأرقام من العناوين المسحوبة).

مش حذف للسجلات: بنختار أفضل نسخة، نكمّل حقولها الناقصة من التانية، ونشيل الزيادة.
المحذوف بيتكتب في /downloads/books_dupes_removed.jsonl (نسخة احتياطية كاملة).

Usage: python3 build/books/dedupe.py [--apply]
"""
import argparse, gzip, json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
BACKUP = '/downloads/books_dupes_removed.jsonl'

DIAC = re.compile(r'[\u064B-\u0652\u0670\u0640]')
NON = re.compile(r'[^\w\u0600-\u06FF ]+')
WS = re.compile(r'\s+')


def norm(s):
    s = unicodedata.normalize('NFKC', str(s or ''))
    s = DIAC.sub('', s)
    s = NON.sub(' ', s)
    s = WS.sub(' ', s).strip().lower()
    return s


def norm_title(t):
    t = norm(t)
    t = re.sub(r'^\d{3,8}\s+', '', t)          # بادئة رقم المسح
    t = re.sub(r'^(?:كتاب|مخطوط)\s+', '', t)
    return t


def norm_author(a):
    a = norm(a)
    a = re.sub(r'^(?:author|by|تأليف|بقلم)\s*:?\s*', '', a)
    a = a.replace('"', '').strip()
    return a


def score(r):
    s = 0
    if r[10]: s += 4                      # رابط PDF
    if r[7]: s += 2                       # صفحات
    if r[5]: s += 1                       # تاريخ
    if r[3]: s += 1                       # ناشر
    if r[8]: s += 1                       # موضوع
    if r[2]: s += 1                       # مؤلف
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    a = ap.parse_args()

    recs = {}
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line:
                r = json.loads(line)
                recs[r[0]] = r

    # تجميع بالـmd5 (لو موجود في الحقول) ثم بالعنوان+المؤلف
    groups = {}
    for i, r in recs.items():
        t = norm_title(r[1])
        if len(t) < 8:
            continue                       # عناوين قصيرة/فارغة: ما نلمسهاش
        au = norm_author(r[2])
        k = ('ta', t, au) if au else ('t', t)
        groups.setdefault(k, []).append(i)

    # تشديد: لازم مؤلف مطابق للطرفين، والسنة متساوية أو واحدة منهم فاضية.
    # (عنوان لوحده مش دليل — كتب كتير بنفس العنوان.)
    def compatible(ids):
        au = {norm_author(recs[i][2]) for i in ids}
        if len(au) != 1 or '' in au:
            return False
        yrs = {str(recs[i][5] or '')[:4] for i in ids}
        yrs.discard('')
        return len(yrs) <= 1
    dupes = {k: v for k, v in groups.items() if len(v) > 1 and compatible(v)}
    total_extra = sum(len(v) - 1 for v in dupes.values())
    print('records=%d groups=%d dup_groups=%d extra_records=%d' % (len(recs), len(groups), len(dupes), total_extra), flush=True)
    for k, v in list(dupes.items())[:5]:
        print('  %s → %d: %s' % (k[1][:50], len(v), ', '.join(v[:3])), flush=True)

    if not a.apply:
        print('dry-run: مفيش أي تغيير. أضف --apply للتنفيذ.')
        return

    removed = []
    for k, ids in dupes.items():
        ids.sort(key=lambda i: (-score(recs[i]), len(recs[i][1] or ''), i))
        keep = recs[ids[0]]
        for other in ids[1:]:
            r = recs[other]
            for f in range(2, min(len(keep), len(r), 15)):
                if not keep[f] and r[f]:
                    keep[f] = r[f]
            removed.append(r)
            del recs[other]

    with open(BACKUP, 'w', encoding='utf-8') as f:
        for r in removed:
            f.write(json.dumps(r, ensure_ascii=False) + '\n')

    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for i in sorted(recs):
            f.write(json.dumps(recs[i], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, MASTER)
    print('applied: removed=%d kept=%d backup=%s' % (len(removed), len(recs), BACKUP), flush=True)


if __name__ == '__main__':
    main()
