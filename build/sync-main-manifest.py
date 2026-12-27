#!/usr/bin/env python3
# يزامن search/manifest.json في الريبو الرئيسي مع المانيفست المنشور على موقع البيانات،
# لأن العميل بيقرا الشظايا من موقع البيانات: أي اختلاف في count/keys/split يخلي أرقام الموقع مختلفة.
import os, shutil, sys

MAIN_DIR = '/downloads/alfihrist2/search'
SRC_DIR = '/downloads/absrepo/search'
NAMES = ['manifest.json', 'manifest.json.gz']

if not os.path.exists(os.path.join(SRC_DIR, 'manifest.json')):
    print('SKIP: مفيش مانيفست في موقع البيانات (%s)' % SRC_DIR)
    sys.exit(0)

changed = []
for n in NAMES:
    src = os.path.join(SRC_DIR, n)
    dst = os.path.join(MAIN_DIR, n)
    if not os.path.exists(src):
        continue
    a = open(src, 'rb').read()
    b = open(dst, 'rb').read() if os.path.exists(dst) else b''
    if a != b:
        shutil.copyfile(src, dst)
        changed.append(n)

print('sync-main-manifest: %s' % (', '.join(changed) if changed else 'مطابق أصلًا'))
