#!/usr/bin/env python3
"""يقسّم ملفات data/isced/<code>.json لأجزاء لكل نوع على حدة:
  <code>.json          → {"count": {"t":..,"b":..,"a":..,"total":..}, "rows": [أول HEAD من كل نوع], "parts": {"t":N,"b":N,"a":N}}
  <code>-<kind>-p2.json → 500 سجل تاليين من نفس النوع
الهدف: العدّاد فورًا + أول صفوف كل نوع موجودة في الملف الصغير (مش 500 رسالة وبعدها صفر كتب)."""
import json, glob, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, 'data', 'isced')
PART = 500
HEAD = 60


def main():
    done = parts = 0
    for p in sorted(glob.glob(os.path.join(D, '*.json'))):
        base = os.path.basename(p)[:-5]
        if '-p' in base:
            continue
        try:
            data = json.load(open(p, encoding='utf-8'))
        except Exception:
            continue
        if isinstance(data, dict) and 'rows' in data and 'parts' in data and isinstance(data.get('parts'), dict):
            continue  # متقسّم بالشكل الجديد
        if isinstance(data, dict):
            # خرائط id→كود (tmap/bmap/amap) وprov.json: مش قوائم سجلات — ما تتلمسش
            continue
        if isinstance(data, dict):
            rows = list(data.get('rows') or [])
            old_parts = data.get('parts')
            if isinstance(old_parts, int):
                for i in range(2, old_parts + 1):
                    q = os.path.join(D, '%s-p%d.json' % (base, i))
                    if os.path.exists(q):
                        rows.extend(json.load(open(q, encoding='utf-8')))
            data = rows
        if not isinstance(data, list):
            continue
        by = {'t': [], 'b': [], 'a': []}
        for r in data:
            if r and r[0] in by:
                by[r[0]].append(r)
        cnt = {k: len(v) for k, v in by.items()}
        cnt['total'] = len(data)
        for old in glob.glob(os.path.join(D, base + '-*.json')):
            os.remove(old)
        head_rows = []
        counts_parts = {}
        for k in ('t', 'b', 'a'):
            rows = by[k]
            head_rows.extend(rows[:HEAD])
            chunks = [rows[i:i + PART] for i in range(HEAD, len(rows), PART)]
            counts_parts[k] = 1 + len(chunks)
            for i, ch in enumerate(chunks, start=2):
                json.dump(ch, open(os.path.join(D, '%s-%s-p%d.json' % (base, k, i)), 'w', encoding='utf-8'),
                          ensure_ascii=False, separators=(',', ':'))
                parts += 1
        out = {'count': cnt, 'rows': head_rows, 'parts': counts_parts}
        tmp = p + '.tmp'
        json.dump(out, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        os.replace(tmp, p)
        done += 1
    print('isced-paginate: %d ملف · %d جزء' % (done, parts))
    return 0


if __name__ == '__main__':
    sys.exit(main())
