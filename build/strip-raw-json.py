#!/usr/bin/env python3
"""يشيل نسخة JSON غير المضغوطة من مجلدات الداتا اللي ليها نسخة .json.gz.

الصفحات بتقرا .gz الأول (gz.js) وبترجع للـ.json لو المضغوط مش موجود — فالملفات اللي
ليها .gz بتبقى تكرار بيضخّم حجم الموقع بلا فايدة.
الملفات اللي ملهاش .gz بتفضل زي ما هي.
"""
import os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = ['data/art/meta', 'data/art/ix', 'data/art/f', 'data/books/meta', 'data/books/ix',
        'data/books/ixc', 'data/books/work', 'data/isced', 'data/rec']


def main():
    dry = '--dry' in sys.argv
    n = 0
    b = 0
    for d in DIRS:
        base = os.path.join(ROOT, d)
        if not os.path.isdir(base):
            continue
        for f in os.listdir(base):
            if not f.endswith('.json'):
                continue
            p = os.path.join(base, f)
            if os.path.exists(p + '.gz'):
                b += os.path.getsize(p)
                n += 1
                if not dry:
                    os.remove(p)
    print('strip-raw-json: %s %d ملف · %.1f ميجا' % ('(dry)' if dry else 'اتشال', n, b / 1048576))
    return 0


if __name__ == '__main__':
    sys.exit(main())
