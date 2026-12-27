#!/usr/bin/env python3
"""MANIFEST: عدد الملفات المتتبَّعة في كل مجلد — للمقارنة بعد أي هجرة أو إعادة بناء.

  python3 scripts/count-manifest.py            # اكتب/حدّث MANIFEST-counts.json
  python3 scripts/count-manifest.py --check    # قارن بالملف، واطبع أي فرق، واخرج بكود 1 لو فيه نقص
"""
import collections, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'MANIFEST-counts.json')
KEYS = ('data/rec', 'data/isced', 'data/home', 'data/list', 'data/art', 'data/books',
        'data/uni', 'data/sim', 'search', 'uni', 'topic', 'assets', 'build', 'scripts')

def counts():
    files = [p for p in subprocess.run(['git', 'ls-tree', '-r', 'HEAD', '--name-only'],
                                       cwd=ROOT, capture_output=True, text=True).stdout.split('\n') if p]
    top = collections.Counter(p.split('/')[0] for p in files)
    out = {'_total': len(files)}
    for k in KEYS:
        out[k] = sum(1 for p in files if p == k or p.startswith(k + '/'))
    for k, v in sorted(top.items()):
        out.setdefault(k, v)
    return out

def main():
    cur = counts()
    if '--check' in sys.argv:
        old = json.load(open(OUT, encoding='utf-8'))
        bad = []
        for k, v in old.items():
            if k.startswith('_'): continue
            if cur.get(k, 0) < v: bad.append((k, v, cur.get(k, 0)))
        if bad:
            for k, o, n in bad: print('FEWER %s: %d -> %d' % (k, o, n))
            print('STOP: ملفات متتبَّعة نقصت'); sys.exit(1)
        print('ok: كل المجلدات >= الأساس'); return
    json.dump(cur, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1, sort_keys=True)
    print('wrote', OUT, 'total', cur['_total'])

if __name__ == '__main__':
    main()
