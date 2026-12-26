#!/usr/bin/env python3
"""يولّد نسخة .gz لكل ملف JSON بيقراه الموقع (isced + meta الكتب + meta المقالات).
الصفحات بتطلب .gz الأول (أصغر بكتير) وبترجع لـ.json لو مش موجود — فالملفات دي لازم تتولد مع كل بناء.
بيتخطى الملفات اللي الـ.gz بتاعها أحدث من الـ.json."""
import glob, gzip, os, shutil, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = ['data/isced', 'data/books/meta', 'data/art/meta']


def main():
    made = skipped = 0
    t0 = time.time()
    for d in DIRS:
        for p in glob.glob(os.path.join(ROOT, d, '*.json')):
            g = p + '.gz'
            if os.path.exists(g) and os.path.getmtime(g) >= os.path.getmtime(p):
                skipped += 1
                continue
            tmp = g + '.tmp'
            with open(p, 'rb') as f, gzip.open(tmp, 'wb', compresslevel=6) as o:
                shutil.copyfileobj(f, o, 1024 * 1024)
            os.replace(tmp, g)
            made += 1
    print('gz: %d ملف مضغوط · %d متخطّى · %.1f ث' % (made, skipped, time.time() - t0))
    return 0


if __name__ == '__main__':
    sys.exit(main())
