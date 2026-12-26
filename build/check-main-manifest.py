#!/usr/bin/env python3
# فحص: نسخة search/manifest.json في الريبو الرئيسي لازم تطابق المانيفست المنشور على موقع البيانات.
# سبب الفحص: الموقع الرئيسي كان بيخدم count=516,395 (قبل الدمج) والعميل بيقرا 476,778.
import json, os, sys, zlib

MAIN = '/downloads/alfihrist2/search/manifest.json'
DATA = '/downloads/absrepo/search/manifest.json'
DATA_GZ = DATA + '.gz'

def load(p):
    try:
        raw = open(p, 'rb').read()
        if raw[:2] == b'\x1f\x8b':
            raw = zlib.decompress(raw, 16 + zlib.MAX_WBITS)
        return json.loads(raw.decode('utf-8'))
    except Exception as e:
        return None

main = load(MAIN)
if not main:
    print('FAIL: search/manifest.json في الريبو الرئيسي مش موجود أو مش مقروء')
    sys.exit(1)

ref = load(DATA_GZ) or load(DATA)
if not ref:
    print('SKIP: مفيش مانيفست في موقع البيانات للمقارنة (%s)' % DATA)
    sys.exit(0)

bad = []
if main.get('count') != ref.get('count'):
    bad.append('count %s != %s' % (main.get('count'), ref.get('count')))
if main.get('docShards') != ref.get('docShards'):
    bad.append('docShards %s != %s' % (main.get('docShards'), ref.get('docShards')))
if len(main.get('keys') or []) != len(ref.get('keys') or []):
    bad.append('keys %d != %d' % (len(main.get('keys') or []), len(ref.get('keys') or [])))
if len(main.get('split') or []) != len(ref.get('split') or []):
    bad.append('split %d != %d' % (len(main.get('split') or []), len(ref.get('split') or [])))

if bad:
    print('FAIL: search/manifest.json في الريبو الرئيسي قديم/مختلف — ' + ' · '.join(bad))
    print('      لازم يتولد من نفس المانيفست الحالي قبل النشر')
    sys.exit(1)
print('OK: search/manifest.json مطابق للمنشور (count=%s)' % main.get('count'))
