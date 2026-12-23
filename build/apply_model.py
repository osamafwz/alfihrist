#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""يطبّق مخرجات المصنّف الإحصائي (data/isced/ml_out.json) على ملفات التصنيف."""
import json, gzip, os, glob
from collections import defaultdict, Counter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IDIR = os.path.join(ROOT, 'data', 'isced')

def rd(p):
    if p.endswith('.gz'):
        return json.load(gzip.open(p, 'rt', encoding='utf-8'))
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    return None

def main():
    OUT = rd(os.path.join(IDIR, 'ml_out.json'))
    if not OUT:
        print('no ml_out.json'); return 1
    lists = defaultdict(list); prov = {}
    def add(typ, rid, title, extra):
        k = typ + str(rid)
        e = OUT.get(k)
        code, reason = (e[0], e[1]) if e else ('', '')
        lists[code or 'unc'].append([typ, rid, title or '', extra or ''])
        prov[k] = [code, reason]
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/rec/*.json*'))):
        recs = rd(f[:-3] if f.endswith('.gz') else f)
        if not recs:
            continue
        for rid, d in recs.items():
            add('t', rid, d[0] or d[1], d[5] if len(d) > 5 else '')
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/books/meta/*.json*'))):
        arr = rd(f[:-3] if f.endswith('.gz') else f)
        if isinstance(arr, list):
            for r in arr:
                add('b', r[0], r[1] if len(r) > 1 else '', r[5] if len(r) > 5 else '')
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/art/meta/*.json*'))):
        arr = rd(f[:-3] if f.endswith('.gz') else f)
        if isinstance(arr, list):
            for r in arr:
                add('a', r[0], r[1] if len(r) > 1 else '', r[3] if len(r) > 3 else '')
    for old in glob.glob(os.path.join(IDIR, '*.json')):
        if os.path.isfile(old) and os.path.basename(old) not in ('ml_out.json', 'audit.json'):
            os.remove(old)
    for code, rows in lists.items():
        payload = rows[:5000] if code == 'unc' else rows
        json.dump(payload, open(os.path.join(IDIR, code + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump(prov, open(os.path.join(IDIR, 'prov.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    for typ, src in (('t', 'tmap'), ('b', 'bmap'), ('a', 'amap')):
        m = {}
        for code, rows in lists.items():
            if code == 'unc':
                continue
            for r in rows:
                if r[0] == typ:
                    m[r[1]] = code
        json.dump(m, open(os.path.join(IDIR, src + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    J = rd(os.path.join(ROOT, 'data', 'isced.json')) or {}
    cnt = {'theses': Counter(), 'books': Counter(), 'articles': Counter()}
    tmap = {'t': 'theses', 'b': 'books', 'a': 'articles'}
    for code, rows in lists.items():
        for r in rows:
            cnt[tmap[r[0]]][('' if code == 'unc' else code)] += 1
    for k in cnt:
        J.setdefault('counts', {})[k] = {'total': sum(cnt[k].values()), 'classified': sum(v for c, v in cnt[k].items() if c), 'by_code': dict(cnt[k])}
    J['list_files'] = {c: len(r) for c, r in lists.items()}
    J['maps'] = {s: len(rd(os.path.join(IDIR, s + '.json')) or {}) for s in ('tmap', 'bmap', 'amap')}
    json.dump(J, open(os.path.join(ROOT, 'data', 'isced.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('reasons', dict(Counter(v[1] for v in prov.values())))
    for k in ('theses', 'books', 'articles'):
        c = J['counts'][k]
        print(k, c['total'], 'classified', c['classified'])
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
