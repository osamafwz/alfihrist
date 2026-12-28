#!/usr/bin/env python3
# فحص بناء: ممنوع أي صفحة جذر فيها عدد جامعات غير stats.universities،
# أو عدد سجلات مرتبطة غير مجموع data/uni/index.json. بيفشل البناء لو لقى اختلاف.
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NUM = r'([0-9][0-9,]*)'
GAP = r'((?:\s*</?[a-zA-Z][^>]*>|\s)*)'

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

pat_u = re.compile(NUM + GAP + r'جامعة(?!\s*ومصدر)')
pat_l = re.compile(NUM + GAP + r'سجل مرتبط')
bad, seen = [], set()

for name in sorted(os.listdir(ROOT)):
    if not name.endswith('.html'):
        continue
    try:
        s = open(os.path.join(ROOT, name), encoding='utf-8').read()
    except Exception:
        continue
    for pat, kind, want in ((pat_u, 'جامعة', UF), (pat_l, 'سجل مرتبط', LF)):
        for m in pat.finditer(s):
            if m.group(1) != want and (name, kind, m.group(1)) not in seen:
                seen.add((name, kind, m.group(1)))
                bad.append((name, kind, m.group(1), want))

if bad:
    print('FAIL: أرقام مخالفة لـ stats.json (المطلوب %s جامعة · %s سجل مرتبط):' % (UF, LF))
    for name, kind, got, want in bad:
        print('  %-28s %-12s %s (المطلوب %s)' % (name, kind, got, want))
    sys.exit(1)

print('OK: أرقام الجامعات مطابقة (%s جامعة · %s سجل مرتبط)' % (UF, LF))
