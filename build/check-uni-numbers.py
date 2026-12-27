#!/usr/bin/env python3
# فحص بناء: ممنوع أي صفحة فيها عدد جامعات غير stats.universities،
# أو عدد سجلات مرتبطة غير مجموع data/uni/index.json. بيفشل البناء لو لقى اختلاف.
import json, os, re, sys

ROOT = '/downloads/alfihrist2'
SKIP_DIRS = {'rec', 'node_modules', '.git', 'build', 'assets', 'data', 'search', 'isced', 'uni', 'topic'}

def read_json(p, fb):
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return fb

stats = read_json(os.path.join(ROOT, 'data/stats.json'), {})
unis = read_json(os.path.join(ROOT, 'data/uni/index.json'), [])
U = int(stats.get('universities') or len(unis) or 0)
L = sum(int(r[1]) for r in unis if isinstance(r, list) and len(r) > 1) if isinstance(unis, list) else 0
UF, LF = format(U, ',d'), format(L, ',d')

pat_u = re.compile(r'([0-9][0-9,]*)\s*جامعة(?!\s*ومصدر)')
pat_l = re.compile(r'([0-9][0-9,]*)\s*سجل مرتبط')
bad = []

for name in sorted(os.listdir(ROOT)):
    if not name.endswith('.html'):
        continue
    p = os.path.join(ROOT, name)
    try:
        s = open(p, encoding='utf-8').read()
    except Exception:
        continue
    for m in pat_u.finditer(s):
        if m.group(1) != UF:
            bad.append((name, 'جامعة', m.group(1), UF))
    for m in pat_l.finditer(s):
        if m.group(1) != LF:
            bad.append((name, 'سجل مرتبط', m.group(1), LF))

if bad:
    print('FAIL: أرقام جامعات مخالفة لـ stats.json (المطلوب %s جامعة · %s سجل مرتبط):' % (UF, LF))
    seen = set()
    for name, kind, got, want in bad:
        k = (name, kind, got)
        if k in seen:
            continue
        seen.add(k)
        print('  %-28s %-12s %s (المطلوب %s)' % (name, kind, got, want))
    sys.exit(1)

print('OK: أرقام الجامعات مطابقة (%s جامعة · %s سجل مرتبط)' % (UF, LF))
