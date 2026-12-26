#!/usr/bin/env python3
"""يولّد نسخة .gz لكل ملف JSON بيقراه الموقع، ويخلّي كل زوج .json/.gz متطابق.

- الملفات في DIRS (+ ملفات الجذر) لازم يكون ليها .gz — بتتولّد لو ناقصة.
- أي ملف تاني عنده .gz موجود بيتحدّث لو الـ.json أحدث منه.
القاعدة: المتصفح بيطلب .gz الأول، فأي .gz قديم = أرقام غلط على الموقع.
"""
import glob, gzip, os, shutil, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = ['data/isced', 'data/books/meta', 'data/art/meta', 'data/art/ix', 'data/home', 'data/list', 'data/uni1']
FILES = ['data/stats.json', 'data/grand_total.json', 'data/topics.json',
         'data/books/manifest.json', 'data/art/manifest.json', 'data/patents/manifest.json',
         'data/books/ix/manifest.json', 'data/art/ix/manifest.json', 'search/manifest.json']


def compress(p):
    g = p + '.gz'
    tmp = g + '.tmp'
    with open(p, 'rb') as f, gzip.open(tmp, 'wb', compresslevel=6) as o:
        shutil.copyfileobj(f, o, 1024 * 1024)
    os.replace(tmp, g)


def main():
    made = skipped = 0
    t0 = time.time()
    todo = []
    for rel in FILES:
        p = os.path.join(ROOT, rel)
        if os.path.exists(p):
            todo.append(p)
    for d in DIRS:
        todo.extend(glob.glob(os.path.join(ROOT, d, '*.json')))
    # أي .json تاني عنده .gz موجود لازم يتزامن
    for base in ('data', 'search'):
        for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, base)):
            dirnames[:] = [x for x in dirnames if x != '.git']
            for fn in filenames:
                if fn.endswith('.json'):
                    p = os.path.join(dirpath, fn)
                    if os.path.exists(p + '.gz'):
                        todo.append(p)
    for p in set(todo):
        if not p.endswith('.json') or not os.path.exists(p):
            continue
        g = p + '.gz'
        if os.path.exists(g) and os.path.getmtime(g) >= os.path.getmtime(p):
            skipped += 1
            continue
        compress(p)
        made += 1
    print('gz: %d ملف مضغوط · %d متخطّى · %.1f ث' % (made, skipped, time.time() - t0))


if __name__ == '__main__':
    main()
