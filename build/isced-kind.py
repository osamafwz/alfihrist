#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""تصنيف ISCED لنوع واحد (theses|books|articles) في عملية مستقلة.

نفس منطق build/isced.py حرفيًا، لكن صفوف القوائم وprov بتتبثّ على الديسك
بدل ما تتجمّع في الذاكرة (isced.py كان بيموت OOM عند ~1.7GB).

المخرجات في data/isced.parts/:
  <kind>.counts.json  ·  <kind>.samples.json  ·  <kind>.rows.jsonl  ·  <kind>.prov.jsonl
الدمج بعد كده في build/isced-merge.py.
"""
import os, sys, glob, json, importlib.util
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_spec = importlib.util.spec_from_file_location('isced', os.path.join(ROOT, 'build', 'isced.py'))
I = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(I)

KIND = None
for i, a in enumerate(sys.argv):
    if a == '--kind' and i + 1 < len(sys.argv):
        KIND = sys.argv[i + 1]
if KIND not in ('theses', 'books', 'articles'):
    print('usage: isced-kind.py --kind theses|books|articles', file=sys.stderr)
    sys.exit(2)

PARTS = os.path.join(ROOT, 'data', 'isced.parts')
os.makedirs(PARTS, exist_ok=True)
_mode = 'a' if os.environ.get('ISCED_APPEND') == '1' else 'w'
rows_f = open(os.path.join(PARTS, KIND + '.rows.jsonl'), _mode, encoding='utf-8')
prov_f = open(os.path.join(PARTS, KIND + '.prov.jsonl'), _mode, encoding='utf-8')


def emit(code, row):
    rows_f.write(json.dumps([code or 'unc', row], ensure_ascii=False, separators=(',', ':')) + '\n')


def prov(k, code, fld):
    prov_f.write(json.dumps([k, [code or '', fld]], ensure_ascii=False, separators=(',', ':')) + '\n')



def stems(rel):
    """جذور شرائح بدون تكرار: meta فيه .json و .json.gz لنفس الشريحة،
    والـglob القديم (*.json*) كان بيقرأ كل شريحة مرتين فيضاعف العدّادات."""
    best = {}
    for f in glob.glob(os.path.join(ROOT, rel, '*.json*')):
        stem = f[:-3] if f.endswith('.gz') else f
        if stem not in best or f.endswith('.gz'):
            best[stem] = f
    return sorted(best)

pick, rd = I.pick, I.rd
DEPT_MAP, SUBJ_MAP, JOUR_MAP = I.DEPT_MAP, I.SUBJ_MAP, I.JOUR_MAP
_NAME_D, _NAME_J, ISCED_MERGED = I._NAME_D, I._NAME_J, I.ISCED_MERGED
BOOKS_AUTO = I.BOOKS_AUTO
ARTICLES_AUTO = I.ARTICLES_AUTO

samples = []

if KIND == 'theses':
    t_cnt = Counter(); t_by = Counter(); t_samples = []
    dp = os.path.join(ROOT, 'data', 'digital-collections.json')
    digital_ids = {r['id'] for r in rd(dp)} if os.path.isfile(dp) else set()
    for f in stems('data/rec'):
        recs = rd(f)
        if not recs:
            continue
        for rid, d in recs.items():
            _is_digital = rid in digital_ids
            _dep = (d[4] or '')
            if _dep.strip() not in DEPT_MAP and _dep.strip() in _NAME_D:
                code, fld = _NAME_D[_dep.strip()], 'src_name'
            else:
                code, fld = pick(DEPT_MAP, _dep, 'src_dept', (d[0] or d[1]))
            if ISCED_MERGED.get(rid):
                code, fld = ISCED_MERGED[rid], 'merged'
            if _is_digital:
                code, fld = None, 'digital'
            kw = fld
            prov('t' + rid, code, fld)
            if code:
                t_cnt[code] += 1; t_by[(code, fld)] += 1
            else:
                t_cnt[''] += 1
            emit(code, ['t', rid, d[0] or '', d[5] or '', (d[2] or '') if len(d) > 2 else '', (d[6] or '') if len(d) > 6 else '', (d[7] or '') if len(d) > 7 else '', (d[15] or '') if len(d) > 15 else ''])
            if len(t_samples) < 40 and code and rid.endswith(('1', '5')):
                t_samples.append({'type': 'thesis', 'id': rid, 'title': d[0][:70], 'code': code, 'field': fld, 'keyword': kw})
    counts = {'total': sum(t_cnt.values()), 'classified': sum(v for k, v in t_cnt.items() if k), 'by_code': dict(t_cnt)}
    samples = t_samples

elif KIND == 'books':
    b_cnt = Counter(); b_samples = []
    for f in stems('data/books/meta'):
        arr = rd(f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            code, fld = pick(SUBJ_MAP, (r[8] if len(r) > 8 else ''), 'src_subject', r[1] if len(r) > 1 else '')
            if BOOKS_AUTO.get(r[0]):
                code, fld = BOOKS_AUTO[r[0]], 'auto'
            kw = fld
            prov('b' + r[0], code, fld)
            b_cnt[code or ''] += 1
            emit(code, ['b', r[0], r[1] or '', ((r[12] if len(r) > 12 else '') or (r[3] if len(r) > 3 else '') or ''), (r[2] if len(r) > 2 else '') or '', r[5] if len(r) > 5 else '', (r[3] if len(r) > 3 else '') or '', (r[10] if len(r) > 10 else '') or ''])
            if len(b_samples) < 40 and code and len(b_samples) % 9 == 0:
                b_samples.append({'type': 'book', 'id': r[0], 'title': (r[1] or '')[:70], 'code': code, 'field': fld, 'keyword': kw})
    counts = {'total': sum(b_cnt.values()), 'classified': sum(v for k, v in b_cnt.items() if k), 'by_code': dict(b_cnt)}
    samples = b_samples

else:
    a_cnt = Counter(); a_samples = []
    _sh = stems('data/art/meta')
    _from = int(os.environ.get('ISCED_SHARD_FROM', '0') or 0)
    _to = int(os.environ.get('ISCED_SHARD_TO', '0') or 0)
    if _to > 0:
        _sh = _sh[_from:_to]
    for f in _sh:
        arr = rd(f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            _jr = (r[3] if len(r) > 3 else '')
            if _jr.strip() not in JOUR_MAP and _jr.strip() in _NAME_J:
                code, fld = _NAME_J[_jr.strip()], 'src_name'
            else:
                code, fld = pick(JOUR_MAP, _jr, 'src_journal', r[1] if len(r) > 1 else '')
            if ARTICLES_AUTO.get(r[0]):
                code, fld = ARTICLES_AUTO[r[0]], 'auto'
            kw = fld
            prov('a' + r[0], code, fld)
            if code and fld == 'title' and len([x for x in a_samples if x.get('field') == 'title']) < 20:
                a_samples.append({'type': 'article', 'id': r[0], 'title': (r[1] or '')[:90], 'code': code, 'field': fld, 'keyword': kw})
            a_cnt[code or ''] += 1
            emit(code, ['a', r[0], r[1] or '', r[3] or '', (r[2] if len(r) > 2 else '') or '', (r[8] if len(r) > 8 else '') or '', (r[7] if len(r) > 7 else '') or '', (r[10] if len(r) > 10 else '') or ''])
            if len(a_samples) < 40 and code and len(a_samples) % 11 == 0:
                a_samples.append({'type': 'article', 'id': r[0], 'title': (r[1] or '')[:70], 'code': code, 'field': fld, 'keyword': kw})
    counts = {'total': sum(a_cnt.values()), 'classified': sum(v for k, v in a_cnt.items() if k), 'by_code': dict(a_cnt)}
    samples = a_samples

rows_f.close(); prov_f.close()
with open(os.path.join(PARTS, KIND + '.counts.json'), 'w', encoding='utf-8') as fh:
    json.dump(counts, fh, ensure_ascii=False)
with open(os.path.join(PARTS, KIND + '.samples.json'), 'w', encoding='utf-8') as fh:
    json.dump(samples, fh, ensure_ascii=False)
print('%s: total=%d classified=%d unclassified=%d' % (KIND, counts['total'], counts['classified'], counts['total'] - counts['classified']))
