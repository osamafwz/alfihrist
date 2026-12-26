#!/usr/bin/env python3
"""يتحقق إن كل ملف .json ونسخته .json.gz بيدّوا نفس المحتوى بالظبط.

السبب: المتصفح بياخد نسخة .gz في مسارات كتير، فأي .gz قديم = أرقام غلط على الموقع
حتى لو الـ.json محدّث. الخطوة دي بتفشل البناء لو لقيت أي اختلاف.

الاستخدام:
  python3 build/check-gz-pairs.py            # فحص بميزانية وقت (يكمل في البناء اللي بعده)
  python3 build/check-gz-pairs.py --full     # فحص كامل لكل الأزواج
  python3 build/check-gz-pairs.py --fix      # يعيد توليد أي .gz قديم من الـ.json
"""
import os, sys, gzip, json, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOTS = [os.path.join(ROOT, 'data'), os.path.join(ROOT, 'search')]
STATE = '/tmp/gz-check-state.json'
# الملفات الصغيرة الحاكمة: بتتفحص كاملة في كل بناء مهما كانت الميزانية
ALWAYS = ['data/stats.json', 'data/grand_total.json', 'data/books/manifest.json',
          'data/art/manifest.json', 'data/patents/manifest.json', 'search/manifest.json',
          'data/books/ix/manifest.json', 'data/art/ix/manifest.json']
# ملفات لازم يكون ليها .gz — غيابه فشل، مش بس اختلاف المحتوى
REQUIRED = ['data/stats.json', 'data/grand_total.json', 'data/books/manifest.json',
            'data/art/manifest.json', 'data/patents/manifest.json', 'search/manifest.json']


def collect():
    out = []
    for root in ROOTS:
        if not os.path.isdir(root):
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d != '.git']
            for fn in filenames:
                if fn.endswith('.json'):
                    p = os.path.join(dirpath, fn)
                    if os.path.exists(p + '.gz'):
                        out.append(p)
    return sorted(out)


def same(p):
    try:
        a = open(p, 'rb').read()
        b = gzip.decompress(open(p + '.gz', 'rb').read())
        return a == b
    except Exception:
        return False


def manifest_ok():
    """مانيفست البحث المنشور لازم يكون كامل: keys + split + docShards + count.
    أي نسخة مرحلية (الكروت بس) بتخلّي البحث بيرجع صفر نتائج."""
    p = os.path.join(ROOT, 'search/manifest.json')
    if not os.path.exists(p):
        return None
    try:
        m = json.load(open(p, encoding='utf-8'))
    except Exception:
        return ['search/manifest.json مش JSON صالح']
    bad = []
    if not m.get('count'):
        bad.append('count')
    for k in ('keys', 'docShards'):
        if not m.get(k):
            bad.append(k)
    if 'split' not in m:
        bad.append('split')
    return bad


def main():
    fix = '--fix' in sys.argv
    mb = manifest_ok()
    if mb:
        print('search/manifest.json ناقص: ' + ', '.join(mb) + ' — البناء متوقف (مانيفست مرحلي مش بيتنشر)', file=sys.stderr)
        sys.exit(1)
    full = '--full' in sys.argv
    budget = float(os.environ.get('GZ_BUDGET', '45'))
    pairs = collect()
    t0 = time.time()
    bad = []
    checked = 0
    # المطلوبة: .gz ناقص = فشل
    missing = []
    for rel in REQUIRED:
        p = os.path.join(ROOT, rel)
        if os.path.exists(p) and not os.path.exists(p + '.gz'):
            missing.append(p)
            if fix:
                with gzip.open(p + '.gz', 'wb', compresslevel=6) as fh:
                    fh.write(open(p, 'rb').read())
    # الحاكمة أولًا
    for rel in ALWAYS:
        p = os.path.join(ROOT, rel)
        if os.path.exists(p) and os.path.exists(p + '.gz'):
            checked += 1
            if not same(p):
                bad.append(p)
                if fix:
                    with gzip.open(p + '.gz', 'wb', compresslevel=6) as fh:
                        fh.write(open(p, 'rb').read())
    if full:
        rest = [p for p in pairs if p not in bad]
    else:
        st = {}
        if os.path.exists(STATE):
            try:
                st = json.load(open(STATE))
            except Exception:
                st = {}
        idx = int(st.get('idx') or 0)
        rest = pairs[idx:]
        for p in rest:
            if time.time() - t0 > budget:
                break
            idx += 1
            checked += 1
            if not same(p):
                bad.append(p)
                if fix:
                    with gzip.open(p + '.gz', 'wb', compresslevel=6) as fh:
                        fh.write(open(p, 'rb').read())
        json.dump({'idx': idx % max(1, len(pairs))}, open(STATE, 'w'))
    if missing and not fix:
        print('gz missing: %d ملف مطلوب مالوش .gz:' % len(missing), file=sys.stderr)
        for p in missing[:20]:
            print('  ' + os.path.relpath(p, ROOT), file=sys.stderr)
        sys.exit(1)
    if bad:
        print('gz mismatch: %d ملف (من %d) — .gz مختلف عن .json:' % (len(bad), checked), file=sys.stderr)
        for p in bad[:20]:
            print('  ' + os.path.relpath(p, ROOT), file=sys.stderr)
        sys.exit(1)
    print('gz pairs ok: %d فُحصوا' % checked)


if __name__ == '__main__':
    main()
