#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""يوحّد الكتب في data/isced.json وملفات data/isced/*.json من نفس الحساب:
يعيد تصنيف الكتب من data/books/meta بنفس منطق isced.py، ويستبدل صفوف 'b' في القوائم
ويحدّث counts['books'] وlist_files وخريطة bmap — بدون إعادة تصنيف الرسائل والمقالات."""
import importlib.util, json, os, shutil
from collections import Counter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('isced', os.path.join(ROOT, 'build', 'isced.py'))
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)

lists = {}
ldir = os.path.join(ROOT, 'data', 'isced')
for f in sorted(os.listdir(ldir)):
    if not f.endswith('.json') or '-p' in f:
        continue
    code = f[:-5]
    try:
        d = json.load(open(os.path.join(ldir, f), encoding='utf-8'))
    except Exception:
        continue
    rows = d.get('rows') if isinstance(d, dict) else d
    lists[code] = [r for r in (rows or []) if isinstance(r, list) and r and r[0] != 'b']

b_cnt = Counter(); b_samples = []; PROV = {}
for f in M.stems('data/books/meta'):
    arr = M.rd(f)
    if not isinstance(arr, list):
        continue
    for r in arr:
        code, fld = M.pick(M.SUBJ_MAP, (r[8] if len(r) > 8 else ''), 'src_subject', r[1] if len(r) > 1 else '')
        if M.BOOKS_AUTO.get(r[0]):
            code, fld = M.BOOKS_AUTO[r[0]], 'auto'
        b_cnt[code or ''] += 1
        PROV['b' + r[0]] = (code or '', fld)
        lists.setdefault(code or 'unc', []).append(['b', r[0], r[1] or '', ((r[12] if len(r) > 12 else '') or (r[3] if len(r) > 3 else '') or ''), (r[2] if len(r) > 2 else '') or '', r[5] if len(r) > 5 else '', (r[3] if len(r) > 3 else '') or '', (r[10] if len(r) > 10 else '') or ''])
        if len(b_samples) < 12 and code and len(b_samples) % 9 == 0:
            b_samples.append({'type': 'book', 'id': r[0], 'title': (r[1] or '')[:70], 'code': code, 'field': fld})

out = json.load(open(os.path.join(ROOT, 'data', 'isced.json'), encoding='utf-8'))
out['counts']['books'] = {'total': sum(b_cnt.values()), 'classified': sum(v for k, v in b_cnt.items() if k), 'by_code': dict(b_cnt)}
out['list_files'] = {c: len(r) for c, r in lists.items()}
old_s = [s for s in (out.get('samples') or []) if s.get('type') != 'book']
out['samples'] = old_s[:24] + b_samples

tmp = os.path.join(ROOT, 'data', 'isced.tmp2')
if os.path.isdir(tmp): shutil.rmtree(tmp)
os.makedirs(tmp)
for code, rows in lists.items():
    payload = rows[:5000] if code == 'unc' else rows
    json.dump(payload, open(os.path.join(tmp, code + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
for lvl in ('broad', 'narrow', 'detail'):
    for c in (out.get('taxonomy', {}).get(lvl) or {}):
        if c and not os.path.exists(os.path.join(tmp, c + '.json')):
            json.dump([], open(os.path.join(tmp, c + '.json'), 'w', encoding='utf-8'))
for lvl in ('broad', 'narrow'):
    for code in (out.get('taxonomy', {}).get(lvl) or {}):
        if not code: continue
        rows = []
        for c in list(lists):
            if c.startswith(code): rows.extend(lists[c])
        json.dump(rows, open(os.path.join(tmp, code + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
# خرائط الأنواع: نبني bmap من جديد ونحتفظ بـ tmap/amap
bm = {}
for code, rows in lists.items():
    if code == 'unc': continue
    for r in rows:
        if r[0] == 'b': bm[r[1]] = code
for typ, src in (('t', 'tmap'), ('a', 'amap')):
    p = os.path.join(ldir, src + '.json')
    if os.path.exists(p):
        shutil.copy(p, os.path.join(tmp, src + '.json'))
json.dump(bm, open(os.path.join(tmp, 'bmap.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
out.setdefault('maps', {})['bmap'] = len(bm)
prov = {}
pp = os.path.join(ldir, 'prov.json')
if os.path.exists(pp):
    try: prov = json.load(open(pp, encoding='utf-8'))
    except Exception: prov = {}
prov = {k: v for k, v in prov.items() if not k.startswith('b')}
prov.update(PROV)
json.dump(prov, open(os.path.join(tmp, 'prov.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
shutil.rmtree(ldir)
os.replace(tmp, ldir)
json.dump(out, open(os.path.join(ROOT, 'data', 'isced.json.tmp'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
os.replace(os.path.join(ROOT, 'data', 'isced.json.tmp'), os.path.join(ROOT, 'data', 'isced.json'))
c = out['counts']['books']
print('books total', c['total'], 'classified', c['classified'], 'unclassified', c['total'] - c['classified'])
print('unc rows', len(lists.get('unc', [])), 'bmap', len(bm))
