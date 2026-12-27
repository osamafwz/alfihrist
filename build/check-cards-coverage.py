#!/usr/bin/env python3
# فحص بناء: كل معرّف في search/idx لازم يكون له مدخل في search/cards،
# وكل معرّف كارت لازم يكون له سجل في search/docs. بيفشل لو فيه فجوة.
import gzip, json, os, glob, sys

ROOT = '/downloads/alfihrist2'
SEARCH = os.path.join(ROOT, 'search')

def load(p):
    raw = open(p, 'rb').read()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    return json.loads(raw)

man_p = os.path.join(SEARCH, 'manifest.json')
if not os.path.exists(man_p):
    print('SKIP: مفيش search/manifest.json')
    sys.exit(0)
MAN = json.load(open(man_p, encoding='utf-8'))
PER = int((MAN.get('cards') or {}).get('per') or 64)
SHARDS = int((MAN.get('cards') or {}).get('shards') or 0)
if not SHARDS:
    print('SKIP: المانيفست مالوش قسم cards')
    sys.exit(0)

card = set()
for n in range(SHARDS):
    p = None
    for ext in ('.json.gz', '.json'):
        c = os.path.join(SEARCH, 'cards', str(n) + ext)
        if os.path.exists(c):
            p = c
            break
    if not p:
        print('FAIL: شظية كارت ناقصة: %d' % n)
        sys.exit(1)
    d = load(p)
    card.update(str(k) for k in d if str(k).isdigit())

idx = set()
for p in glob.glob(os.path.join(SEARCH, 'idx', '*')):
    d = load(p)
    if not isinstance(d, dict):
        continue
    for tok, post in d.items():
        if isinstance(post, dict):
            idx.update(str(k) for k in post if str(k).isdigit())

doc = set()
for p in glob.glob(os.path.join(SEARCH, 'docs', '*')):
    d = load(p)
    if isinstance(d, dict):
        doc.update(str(k) for k in d if str(k).isdigit())

no_card = sorted(idx - card)
no_doc = sorted(card - doc)
if no_card or no_doc:
    print('FAIL: فجوة بين idx والكروت — %d معرّف في idx بلا كارت، %d كارت بلا سجل docs' % (len(no_card), len(no_doc)))
    print('  أمثلة بلا كارت:', no_card[:10])
    print('  أمثلة كارت بلا سجل:', no_doc[:10])
    sys.exit(1)

print('OK: تغطية الكروت كاملة (idx %d · cards %d · docs %d)' % (len(idx), len(card), len(doc)))
