#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""قياس نموذج الإسناد (src/anchor/weak) على السجلات المنشورة حالياً."""
import sys, os, json, gzip, glob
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

kind = Counter()
weak_by_domain = Counter()
src_by_domain = Counter()
anchor_by_domain = Counter()
samples_weak = defaultdict(list)
cur = {}
newcode = {}

for f in sorted(glob.glob(os.path.join(ROOT, 'data/rec/*.json*'))):
    recs = rd(f[:-3] if f.endswith('.gz') else f)
    if not recs:
        continue
    for rid, d in recs.items():
        title = d[0] or d[1] or ''
        c4 = (d[4] or '').strip()
        old, _, _ = I.classify([('subjects', d[10]), ('college', d[4])], title=title)
        cur[rid] = old
        code = None
        if c4 and c4 in MAP4:
            code, k, reason = MAP4[c4], 'src', f'[4]={c4[:40]}'
        else:
            code, k, reason = I.classify_full([('subjects', d[10]), ('college', d[4])], title)
        kind[k] += 1
        newcode[rid] = code
        if k == 'weak':
            weak_by_domain[old or ''] += 1
            if len(samples_weak[old or '']) < 2:
                samples_weak[old or ''].append((title[:70], reason))
        elif k == 'src':
            src_by_domain[code] += 1
        elif k == 'anchor':
            anchor_by_domain[code] += 1

for typ, pat, fields in (('book', 'data/books/meta/*.json*', lambda r: [('subject', r[8] if len(r) > 8 else '')]),
                         ('article', 'data/art/meta/*.json*', lambda r: [('journal', r[3] if len(r) > 3 else '')])):
    for f in sorted(glob.glob(os.path.join(ROOT, pat))):
        arr = rd(f[:-3] if f.endswith('.gz') else f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            title = r[1] if len(r) > 1 else ''
            old, _, _ = I.classify(fields(r), title=title)
            code, k, reason = I.classify_full(fields(r), title)
            kind[k] += 1
            if k == 'weak':
                weak_by_domain[old or ''] += 1
                if len(samples_weak[old or '']) < 2:
                    samples_weak[old or ''].append((title[:70], reason))

# 1041 / 1031 قبل/بعد (الرسائل)
res = {}
for code in ('1041', '1031'):
    ids = set(r[1] for r in rd(os.path.join(ROOT, 'data/isced', code + '.json')) if r[0] == 't')
    before = len(ids)
    stay = [i for i in ids if newcode.get(i) == code]
    res[code] = {'before': before, 'after': len(stay), 'left': before - len(stay)}

out = {'kinds': dict(kind),
       'weak_top': [[c, (I.DETAIL.get(c) or I.NARROW.get(c) or I.BROAD.get(c, 'غير مصنّف')), n] for c, n in weak_by_domain.most_common(15)],
       'domains_with_weak': len(weak_by_domain),
       'weak_samples': {c: v for c, v in list(samples_weak.items())[:6]},
       'src_by_domain': dict(src_by_domain.most_common(10)),
       'anchor_by_domain': dict(anchor_by_domain.most_common(10)),
       '1041_1031': res}
json.dump(out, open('/tmp/prov.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
