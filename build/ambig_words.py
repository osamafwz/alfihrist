#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حصر الكلمات الملتبسة: كل كلمة تظهر في أكتر من مجال، مرتّبة بعدد السجلات المتأثرة."""
import sys, os, json, gzip, glob, re
from collections import Counter, defaultdict

ROOT = '/downloads/alfihrist'
sys.path.insert(0, ROOT + '/build')
import isced as I

def rd(p):
    if p.endswith('.gz'):
        return json.load(gzip.open(p, 'rt', encoding='utf-8'))
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    return None

# كلمة -> مجالاتها
word2codes = defaultdict(set)
for code, kws in I.RULES_N:
    for kw in kws:
        word2codes[kw].add(code)

amb = {w: sorted(c) for w, c in word2codes.items() if len(c) > 1}
print('ambiguous words:', len(amb))
for w, c in sorted(amb.items(), key=lambda kv: -len(kv[1]))[:40]:
    print(f'  {w:26} {c}')

PAT = re.compile(r'(?<![\w\u0621-\u064A])(?:ال)?(?:' + '|'.join(re.escape(w) for w in sorted(amb, key=len, reverse=True)) + r')(?![\w\u0621-\u064A])')

hits = Counter()
def scan(text):
    t = I.norm(text or '')
    if not t:
        return
    seen = set()
    for m in PAT.finditer(t):
        w = m.group(0)
        for cand in (w, w[2:] if w.startswith('ال') else None):
            if cand and cand in amb:
                seen.add(cand)
    for w in seen:
        hits[w] += 1

for f in sorted(glob.glob(os.path.join(ROOT, 'data/rec/*.json*'))):
    recs = rd(f[:-3] if f.endswith('.gz') else f)
    if not recs:
        continue
    for rid, d in recs.items():
        scan((d[4] or '') + ' ' + (d[10] or '') + ' ' + (d[0] or d[1] or ''))
for pat, idx in (('data/books/meta/*.json*', 8), ('data/art/meta/*.json*', 3)):
    for f in sorted(glob.glob(os.path.join(ROOT, pat))):
        arr = rd(f[:-3] if f.endswith('.gz') else f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            scan(((r[idx] if len(r) > idx else '') or '') + ' ' + ((r[1] if len(r) > 1 else '') or ''))

top = hits.most_common(30)
out = {'ambiguous_total': len(amb), 'top30': [[w, n, amb[w]] for w, n in top]}
json.dump(out, open('/tmp/ambig.json', 'w'), ensure_ascii=False, indent=1)
print('\nTOP 30 by affected records:')
for w, n in top:
    print(f'  {w:24} {n:>7}  -> {amb[w]}')
