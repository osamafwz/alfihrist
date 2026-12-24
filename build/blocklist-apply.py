#!/usr/bin/env python3
"""يطبّق قائمة الحظر (data/blocklist.json) على كل الماسترات: كتب · مقالات · رسائل · براءات.

مطابقة دقيقة فقط:
- id مطابق حرفيًا للحقل الأول، وجوه عائلته (ids_by_family)
- اسم محظور (regex) في أي حقل نصي
- رابط ملف مطابق حرفيًا
- عنوان مطابق (بعد تطبيع المسافات) لقوائم العناوين المحظورة

--dry للعدّ فقط. نسخة احتياطية قبل أي كتابة.
"""
import gzip, json, os, re, shutil, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'build'))
import blocklist

CHECK = '--check' in sys.argv
DRY = CHECK or '--dry' in sys.argv
STAMP = time.strftime('%Y%m%d-%H%M%S')
BL = blocklist.load()
RAW = json.load(open(os.path.join(ROOT, 'data', 'blocklist.json'), encoding='utf-8'))
TITLES = {k: {re.sub(r'\s+', ' ', t).strip() for t in v} for k, v in (RAW.get('titles') or {}).items()}
URLS = BL['urls']
WS = re.compile(r'\s+')


def norm_t(s):
    return WS.sub(' ', str(s or '')).strip()


def check(kind, rid, fields):
    if str(rid or '').strip() in BL['ids_by_family'].get(kind, set()):
        return 'id'
    for v in fields.values():
        if v and BL['re'] and BL['re'].search(str(v)):
            return 'name'
        if v and str(v).strip() in URLS:
            return 'url'
    t = TITLES.get(kind)
    if t:
        for key in ('title', 'title_ar'):
            if norm_t(fields.get(key)) in t:
                return 'title'
    return ''


def run_jsonl(kind, path):
    if not os.path.exists(path):
        return {'kind': kind, 'missing': True}
    if not DRY:
        shutil.copy2(path, path + '.bak-blocklist-' + STAMP)
    removed, kept = [], 0
    fo = None if DRY else gzip.open(path + '.tmp', 'wt', encoding='utf-8')
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            if not line.strip():
                continue
            r = json.loads(line)
            fld = {'title': r[1] if len(r) > 1 else '', 'author': r[2] if len(r) > 2 else '',
                   'publisher': r[3] if len(r) > 3 else '', 'subject': r[8] if len(r) > 8 else '',
                   'pdf_lo': r[10] if len(r) > 10 else '', 'pdf_hi': r[11] if len(r) > 11 else ''}
            why = check(kind, r[0] if r else '', fld)
            if why:
                removed.append([r[0], why])
                continue
            kept += 1
            if fo:
                fo.write(line if line.endswith('\n') else line + '\n')
    if fo:
        fo.close()
        os.replace(path + '.tmp', path)
    return {'kind': kind, 'removed': len(removed), 'kept': kept, 'sample': removed[:6]}


def run_theses(path):
    if not os.path.exists(path):
        return {'kind': 'theses', 'missing': True}
    if not DRY:
        shutil.copy2(path, path + '.bak-blocklist-' + STAMP)
    d = json.load(gzip.open(path, 'rt', encoding='utf-8'))
    recs = d.get('records') or []
    out, removed = [], []
    for r in recs:
        fld = {'title': r.get('title'), 'title_ar': r.get('title_ar'), 'author': r.get('author'),
               'supervisor': r.get('supervisor'), 'pdf': r.get('pdf'), 'url': r.get('url'),
               'uni': r.get('university')}
        why = check('theses', r.get('id'), fld)
        if why:
            removed.append([r.get('id'), why])
        else:
            out.append(r)
    if not DRY:
        d['records'] = out
        d.setdefault('meta', {})['count'] = len(out)
        tmp = path + '.tmp'
        with gzip.open(tmp, 'wt', encoding='utf-8') as f:
            json.dump(d, f, ensure_ascii=False)
        os.replace(tmp, path)
    return {'kind': 'theses', 'removed': len(removed), 'kept': len(out), 'sample': removed[:6]}


jobs = [
    ('books', os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')),
    ('articles', os.path.join(ROOT, 'data', 'master', 'art', 'articles.jsonl.gz')),
    ('patents', os.path.join(ROOT, 'data', 'master', 'patents', 'records.jsonl.gz')),
]
total = 0
for kind, path in jobs:
    r = run_jsonl(kind, path)
    print(json.dumps(r, ensure_ascii=False), flush=True)
    total += r.get('removed', 0)
if CHECK or os.environ.get('BL_SKIP_THESES'):
    print(json.dumps({'kind': 'theses', 'skipped': 'check mode — التدفّق في blocklist-theses.py'}, ensure_ascii=False), flush=True)
    r = {'kind': 'theses', 'skipped': True}
else:
    r = run_theses(os.path.join(ROOT, 'data', 'master', 'theses.json.gz'))
print(json.dumps(r, ensure_ascii=False), flush=True)
total += r.get('removed', 0)
print(json.dumps({'dry': DRY, 'check': CHECK, 'total_removed': total}, ensure_ascii=False), flush=True)
if CHECK and total:
    sys.exit(2)
