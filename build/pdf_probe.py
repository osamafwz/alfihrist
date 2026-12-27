#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""فحص روابط الـPDF لكل سجل: هل بترجّع ملف مباشر ولا صفحة HTML؟

- يشتغل على دفعات (حسب الوقت) ويكتب /downloads/pdf_probe.jsonl (قابل للاستئناف).
- لكل سجل: المفتاح (t<id>/b<id>/a<id>) + الرابط + النتيجة (direct/html/blocked/err).
"""
import json, gzip, os, glob, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from collections import Counter

ROOT = '/downloads/alfihrist'
OUT = '/downloads/pdf_probe.jsonl'


def rd(p):
    p = p[:-3] if p.endswith('.gz') else p
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    return json.load(open(p, encoding='utf-8'))


def items():
    out = []
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/rec/*.json*'))):
        for rid, d in rd(f).items():
            u = str(d[15]) if len(d) > 15 else ''
            if u:
                out.append(('t' + str(rid), u))
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/books/meta/*.json*'))):
        for r in rd(f):
            u = str(r[10]) if len(r) > 10 else ''
            if u:
                out.append(('b' + str(r[0]), u))
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/art/meta/*.json*'))):
        for r in rd(f):
            u = str(r[10]) if len(r) > 10 else ''
            if u:
                out.append(('a' + str(r[0]), u))
    return out


def probe(u):
    try:
        o = subprocess.run(['curl', '-sIL', '--max-time', '7', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                            '-o', '/dev/null', '-w', '%{http_code} %{content_type}', u],
                           capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return 'err', ''
    code, _, ct = o.partition(' ')
    ct = ct.split(';')[0].strip().lower()
    if code in ('200', '206'):
        return ('direct' if 'pdf' in ct else 'html'), ct
    if code[:1] in ('4', '5'):
        return 'blocked', code
    return 'err', code


def main():
    budget = float(sys.argv[1]) if len(sys.argv) > 1 else 90.0
    done = set()
    if os.path.exists(OUT):
        with open(OUT, encoding='utf-8') as fh:
            for line in fh:
                try:
                    done.add(json.loads(line)['k'])
                except Exception:
                    pass
    todo = [(k, u) for k, u in items() if k not in done]
    print('remaining', len(todo), flush=True)
    if not todo:
        return summary()
    t0 = time.time()
    n = 0
    with open(OUT, 'a', encoding='utf-8') as fh, ThreadPoolExecutor(max_workers=40) as ex:
        batch = 400
        for i in range(0, len(todo), batch):
            if time.time() - t0 > budget:
                break
            chunk = todo[i:i + batch]
            res = list(ex.map(lambda kv: probe(kv[1]), chunk))
            for (k, u), (st, ct) in zip(chunk, res):
                fh.write(json.dumps({'k': k, 'u': u[:300], 's': st, 'ct': ct}, ensure_ascii=False) + '\n')
                n += 1
            fh.flush()
    print('probed %d in %.0fs' % (n, time.time() - t0), flush=True)
    if n and len(todo) - n > 0:
        print('remaining', len(todo) - n, flush=True)
    else:
        summary()


def summary():
    c = Counter()
    with open(OUT, encoding='utf-8') as fh:
        for line in fh:
            c[json.loads(line)['s']] += 1
    print('SUMMARY', dict(c), flush=True)


if __name__ == '__main__':
    main()
