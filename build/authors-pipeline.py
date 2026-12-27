#!/usr/bin/env python3
"""خط أنابيب تعريب أسماء المؤلفين (طريقة المولى).

المرحلة 1:  python3 build/authors-pipeline.py plan  --limit N
            يطلع /downloads/author_queries.jsonl  [{i, title, latin}]
المرحلة 2:  لكل سؤال: tools web_search --query '"<العنوان>"' --limit 5
            النتايج تتحفظ في /downloads/author_results/<i>.json
المرحلة 3:  python3 build/authors-pipeline.py merge
            يقرأ النتايج، يستخرج اسم المؤلف من حقل صريح فقط
            (المؤلف/الكاتب/تأليف/بقلم أو بعد شرطة في عنوان النتيجة)،
            ويطلع /downloads/authors-ar.jsonl  {latin, arabic, source, ok}
لا تخمين: أي سجل من غير حقل صريح يفضل needs_review.
"""
import sys, gzip, json, re, os, glob, collections

BOOKS = 'data/books/books.jsonl.gz'
QUERIES = '/downloads/author_queries.jsonl'
RESULTS = '/downloads/author_results'
OUT = '/downloads/authors-ar.jsonl'

AR = re.compile(r'[\u0600-\u06FF]')


def plan(limit):
    seen = collections.Counter()
    first = {}
    with gzip.open(BOOKS, 'rt', encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            t = str(r[1] or '').strip()
            a = str(r[2] or '').strip()
            if not t or not a or AR.search(t):
                continue
            if AR.search(a):          # المؤلف معرّب أصلًا
                continue
            key = a.lower()
            seen[key] += 1
            if key not in first:
                first[key] = (t, a)
    rows = []
    for i, (key, n) in enumerate(seen.most_common(limit or None)):
        t, a = first[key]
        rows.append({'i': i, 'n': n, 'title': re.sub(r'\s+', ' ', t).strip().rstrip(':')[:120], 'latin': a})
    with open(QUERIES, 'w', encoding='utf-8') as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + '\n')
    print('planned', len(rows), 'queries ->', QUERIES)


FIELD = re.compile(r'(?:المؤلف|الكاتب|تأليف|بقلم)\s*[:\-–]?\s*([\u0600-\u06FF][^|\n]{2,60})')
SEP = re.compile(r'\s[—–]\s')


def clean_name(s):
    s = re.sub(r'\s+', ' ', s).strip(' .،,؛:-')
    if not AR.search(s):
        return None
    if re.search(r'\d', s):
        return None
    w = s.split()
    if not (1 < len(w) <= 6):
        return None
    return s


def merge():
    out = []
    for qf in sorted(glob.glob(RESULTS + '/*.json')):
        i = os.path.basename(qf)[:-5]
        try:
            d = json.load(open(qf, encoding='utf-8'))
        except Exception:
            continue
        if isinstance(d, dict):
            d = d.get('results') or []
        name = None
        src = None
        for r in d[:5]:
            title = (r.get('title') or '')
            parts = SEP.split(title)
            if len(parts) > 1:
                cand = clean_name(parts[-1])
                if cand:
                    name, src = cand, r.get('url') or r.get('domain')
                    break
            for h in (r.get('highlights') or []):
                m = FIELD.search(h)
                if m:
                    cand = clean_name(m.group(1))
                    if cand:
                        name, src = cand, r.get('url') or r.get('domain')
                        break
            if name:
                break
        out.append({'i': int(i), 'arabic': name, 'source': src, 'ok': bool(name)})
    out.sort(key=lambda x: x['i'])
    with open(OUT, 'w', encoding='utf-8') as f:
        for r in out:
            f.write(json.dumps(r, ensure_ascii=False) + '\n')
    ok = sum(1 for r in out if r['ok'])
    print('merged', len(out), 'converted', ok, '->', OUT)


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'plan'
    if cmd == 'plan':
        lim = int(sys.argv[3]) if len(sys.argv) > 3 else 2000
        plan(lim)
    elif cmd == 'merge':
        merge()
    else:
        print(__doc__)
