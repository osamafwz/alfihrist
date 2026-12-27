#!/usr/bin/env python3
"""يطبّق قائمة الحظر (data/blocklist.json) على كل الماسترات — ويشتغل كفحص إلزامي للبناء.

الأوضاع:
  (بلا فلاج)   يحذف السجلات المحظورة من الماستر (نسخة احتياطية قبل الكتابة).
  --dry        عدّ فقط بدون كتابة.
  --check      فحص فقط، بدون كتابة، مع رموز خروج صريحة:
                 0 = نظيف (مفيش سجل محظور)
                 2 = فيه مطابقة (البناء لازم يقف)
                 3 = الفحص نفسه فشل (البناء لازم يقف كمان — fail-closed)

كل الماسترات بتتقرا بالتدفق (streaming) — ماستر الرسائل ٢١٠ ميجا ومينفعش يتحمّل كامل في الرام.
مسارات الماستر ممكن تتغيّر بمتغيّرات بيئة (BL_BOOKS/BL_ART/BL_THESES/BL_PATENTS) للاختبار.
"""
import codecs, gzip, json, os, re, shutil, sys, time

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

PATHS = {
    'books': os.environ.get('BL_BOOKS') or os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz'),
    'articles': os.environ.get('BL_ART') or os.path.join(ROOT, 'data', 'master', 'art', 'articles.jsonl.gz'),
    'patents': os.environ.get('BL_PATENTS') or os.path.join(ROOT, 'data', 'master', 'patents', 'records.jsonl.gz'),
    'theses': os.environ.get('BL_THESES') or os.path.join(ROOT, 'data', 'master', 'theses.json.gz'),
}


def norm_t(s):
    return WS.sub(' ', str(s or '')).strip()


# قاعدة المولى (٢٥ ديسمبر): الحظر على **حقل المؤلف** بس — ذكر الاسم في العنوان مسموح.
AUTHOR_KEYS = ('author', 'authors', 'author_ar', 'writer', 'contributors')


def check(kind, rid, fields):
    if str(rid or '').strip() in BL['ids_by_family'].get(kind, set()):
        return 'id'
    for k in AUTHOR_KEYS:
        v = fields.get(k)
        if v and BL['re'] and BL['re'].search(str(v)):
            return 'name'
    for k, v in fields.items():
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
        raise FileNotFoundError(path)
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
    """تدفّق على ملف الرسائل (كائن JSON واحد كبير) — نفس محرّك blocklist-theses.py."""
    if not os.path.exists(path):
        raise FileNotFoundError(path)
    if not DRY:
        shutil.copy2(path, path + '.bak-blocklist-' + STAMP)
    raw = gzip.open(path, 'rb')
    dec = codecs.getincrementaldecoder('utf-8')('surrogateescape')
    buf = ''
    while '"records"' not in buf:
        b = raw.read(1 << 20)
        if not b:
            raise ValueError('records[] not found in ' + path)
        buf += dec.decode(b, not b)
    idx = buf.index('"records"')
    head = buf[:idx] + '"records":['
    rest = buf[idx + len('"records"'):]
    rest = rest[rest.index('[') + 1:]

    out = None if DRY else gzip.open(path + '.tmp', 'wt', encoding='utf-8', errors='surrogateescape')
    removed, kept = [], 0
    first = True
    st = {'depth': 0, 'instr': False, 'esc': False, 'cur': []}

    def flush(obj):
        nonlocal first, kept
        try:
            rec = json.loads(obj)
        except Exception:
            rec = None
        if rec is not None:
            fld = {'title': rec.get('title'), 'title_ar': rec.get('title_ar'), 'author': rec.get('author'),
                   'supervisor': rec.get('supervisor'), 'pdf': rec.get('pdf'), 'url': rec.get('url'),
                   'uni': rec.get('university')}
            why = check('theses', rec.get('id'), fld)
            if why:
                removed.append([rec.get('id'), why])
                return
        kept += 1
        if out:
            out.write(('' if first else ',') + obj)
        first = False

    def feed(chunk):
        for ch in chunk:
            if st['depth'] == 0:
                if ch == '{':
                    st['depth'] = 1
                    st['cur'] = ['{']
                continue
            st['cur'].append(ch)
            if st['esc']:
                st['esc'] = False
                continue
            if ch == '\\' and st['instr']:
                st['esc'] = True
            elif ch == '"':
                st['instr'] = not st['instr']
            elif not st['instr']:
                if ch == '{':
                    st['depth'] += 1
                elif ch == '}':
                    st['depth'] -= 1
                    if st['depth'] == 0:
                        flush(''.join(st['cur']))
                        st['cur'] = []

    if out:
        out.write(head)
    feed(rest)
    while True:
        b = raw.read(1 << 20)
        if not b:
            break
        feed(dec.decode(b, False))
    feed(dec.decode(b'', True))
    raw.close()
    if out:
        out.write(']}')
        out.close()
        os.replace(path + '.tmp', path)
    return {'kind': 'theses', 'removed': len(removed), 'kept': kept, 'sample': removed[:6]}


def main():
    total = 0
    found = 0
    errors = []
    for kind in ('books', 'articles', 'patents', 'theses'):
        path = PATHS[kind]
        try:
            r = run_theses(path) if kind == 'theses' else run_jsonl(kind, path)
            print(json.dumps(r, ensure_ascii=False), flush=True)
            total += r.get('removed', 0)
        except Exception as e:
            errors.append({'kind': kind, 'error': str(e)})
            print(json.dumps({'kind': kind, 'error': str(e)}, ensure_ascii=False), flush=True)
    print(json.dumps({'mode': 'check' if CHECK else ('dry' if DRY else 'apply'),
                      'total_removed': total, 'errors': len(errors)}, ensure_ascii=False), flush=True)
    if CHECK:
        if errors:
            return 3          # الفحص نفسه فشل → البناء يقف (fail-closed)
        return 2 if total else 0
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
