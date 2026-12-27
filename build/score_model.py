#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""نموذج التنقيط: لكل سجل درجة لكل مجال، والفائز لازم يعدّي حد أدنى وفارق أدنى."""
import sys, os, json, gzip, glob, random
from collections import Counter, defaultdict

ROOT = '/downloads/alfihrist'
sys.path.insert(0, ROOT + '/build')
import isced as I

MAP12 = {'الطب والعلوم الصحية': '09', 'العلوم الطبيعية': '05', 'الاقتصاد وإدارة الأعمال': '04',
         'الهندسة': '07', 'التربية والتعليم': '01', 'العلوم الاجتماعية والإعلام': '03',
         'الآداب واللغات': '02', 'القانون': '04', 'علوم الحاسوب وتقنية المعلومات': '06',
         'الشريعة والدراسات الإسلامية': '02', 'علم النفس والإرشاد': '03', 'الفنون والتصميم': '02',
         'الزراعة والغذاء': '08', 'التربية الرياضية': '10', 'مواضيع أخرى': ''}

def rd(p):
    if p.endswith('.gz'):
        return json.load(gzip.open(p, 'rt', encoding='utf-8'))
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    return None

survey = json.load(open('/tmp/survey.json'))
MAP4 = {}
for k4, rows in survey['tab4_12'].items():
    k = k4.strip()
    if not k or not rows:
        continue
    n = sum(x[1] for x in rows)
    top, cnt = rows[0]
    if n and cnt / n >= 0.95 and MAP12.get(top.strip()):
        MAP4[k] = MAP12[top.strip()]

import re as _re

_W = {}
def _anchors_of(code):
    return [a for a in I.ANCHORS_N.get(code, []) if a not in I._KWS_BY_CODE.get(code, set())]

for _code, _kws in I.RULES_N:
    for _kw in _kws:
        _w = 2.0 if (' ' in _kw or _kw in I.TITLE_OK) else (0.5 if _kw in I.GENERIC else 1.0)
        _W.setdefault(_kw, []).append((_code, _w))
    for _a in _anchors_of(_code):
        _W.setdefault(_a, []).append((_code, 3.0))

_ALT = '|'.join(_re.escape(w) for w in sorted(_W, key=len, reverse=True))
_PAT = _re.compile(r'(?<![\w\u0621-\u064A])(?:ال)?(?:' + _ALT + r')(?![\w\u0621-\u064A])')

def score_text(parts):
    t = I.norm(' '.join(p for p in parts if p))
    if not t:
        return None, 0, 0, ''
    sc = defaultdict(float)
    why = defaultdict(list)
    allowed = {}
    for m in _PAT.finditer(t):
        word = m.group(0)
        cands = [word]
        if word.startswith('ال'):
            cands.append(word[2:])
        for cand in cands:
            ok = I.HOMONYMS_N.get(cand)
            if ok is not None and cand not in allowed:
                allowed[cand] = {c for c, ws in ok.items() if any(I._has(t, x) for x in ws)}
            for code, w in _W.get(cand, ()):
                if ok is not None and code not in allowed[cand]:
                    continue
                sc[code] += w
                if len(why[code]) < 4:
                    why[code].append(f'{cand}+{w:g}')
    if not sc:
        return None, 0, 0, ''
    ranked = sorted(sc.items(), key=lambda kv: -kv[1])
    top1 = ranked[0]
    top2 = ranked[1][1] if len(ranked) > 1 else 0.0
    return top1[0], top1[1], top2, ' '.join(why[top1[0]][:4])

records = []  # (type, id, title, fields_text, src_code)
for f in sorted(glob.glob(os.path.join(ROOT, 'data/rec/*.json*'))):
    recs = rd(f[:-3] if f.endswith('.gz') else f)
    if not recs:
        continue
    for rid, d in recs.items():
        c4 = (d[4] or '').strip()
        src = MAP4.get(c4) if c4 else None
        records.append(('t', rid, d[0] or d[1] or '', [d[4] or '', d[10] or ''], src))
for f in sorted(glob.glob(os.path.join(ROOT, 'data/books/meta/*.json*'))):
    arr = rd(f[:-3] if f.endswith('.gz') else f)
    if isinstance(arr, list):
        for r in arr:
            records.append(('b', r[0], r[1] if len(r) > 1 else '', [r[8] if len(r) > 8 else ''], None))
for f in sorted(glob.glob(os.path.join(ROOT, 'data/art/meta/*.json*'))):
    arr = rd(f[:-3] if f.endswith('.gz') else f)
    if isinstance(arr, list):
        for r in arr:
            records.append(('a', r[0], r[1] if len(r) > 1 else '', [r[3] if len(r) > 3 else ''], None))

ids1041 = set(r[1] for r in rd(os.path.join(ROOT, 'data/isced/1041.json')) if r[0] == 't')
ids1031 = set(r[1] for r in rd(os.path.join(ROOT, 'data/isced/1031.json')) if r[0] == 't')

scen = [(1, 1), (2, 2), (3, 2), (2, 3), (3, 3), (4, 3)]
res = {s: Counter() for s in scen}
d1041 = {s: Counter() for s in scen}
d1031 = {s: Counter() for s in scen}
sample2 = []

for typ, rid, title, fields, src in records:
    if src:
        for s in scen:
            res[s]['src'] += 1
        if rid in ids1041 and typ == 't':
            for s in scen:
                d1041[s]['stay' if src == '1041' else 'left'] += 1
        if rid in ids1031 and typ == 't':
            for s in scen:
                d1031[s]['stay' if src == '1031' else 'left'] += 1
        continue
    code, s1, s2, why = score_text(fields + [title])
    for mn, mg in scen:
        if code and s1 >= mn and (s1 - s2) >= mg:
            res[(mn, mg)]['score'] += 1
            if typ == 't' and rid in ids1041:
                d1041[(mn, mg)]['stay' if code == '1041' else 'left'] += 1
            if typ == 't' and rid in ids1031:
                d1031[(mn, mg)]['stay' if code == '1031' else 'left'] += 1
        else:
            res[(mn, mg)]['unc'] += 1
    if code and s1 >= 2 and (s1 - s2) >= 2:
        sample2.append((code, title[:95], s1, s1 - s2, why[:60]))

total = len(records)
out = {'total': total,
       'scenarios': {f'min{mn}_margin{mg}': {'src': res[(mn, mg)]['src'], 'score': res[(mn, mg)]['score'],
                                             'classified': res[(mn, mg)]['src'] + res[(mn, mg)]['score'],
                                             'unclassified': res[(mn, mg)]['unc'],
                                             'pct_classified': round(100 * (res[(mn, mg)]['src'] + res[(mn, mg)]['score']) / total, 1)}
                     for (mn, mg) in scen},
       'd1041': {f'min{mn}_margin{mg}': dict(d1041[(mn, mg)]) for (mn, mg) in scen},
       'd1031': {f'min{mn}_margin{mg}': dict(d1031[(mn, mg)]) for (mn, mg) in scen}}
json.dump(out, open('/tmp/scen5.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
random.seed(5)
samp = random.sample(sample2, min(100, len(sample2)))
with open('/tmp/sample_after.txt', 'w', encoding='utf-8') as fh:
    for i, (code, title, s1, mg, why) in enumerate(samp, 1):
        fh.write(f"{i}\t{code}\t{s1:g}\t{mg:g}\t{title}\t{why}\n")
print('sample100 written', len(samp))
