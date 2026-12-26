#!/usr/bin/env python3
"""Rebuild data/books/idmap.json ({id: "shard:index"}) from the meta shards.
The book page resolves ids through this map, so it must be regenerated after
any ingest that adds records."""
import gzip, json, glob, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')

m = {}
for f in sorted(glob.glob(os.path.join(BK, 'meta', '*.json*'))):
    sh = os.path.basename(f).split('.')[0]
    raw = open(f, 'rb').read()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    for i, r in enumerate(json.loads(raw)):
        if r and r[0]:
            m[str(r[0])] = sh + ':' + str(i)

gz = os.path.join(BK, 'idmap.json.gz')
if os.path.exists(gz):
    os.remove(gz)
with open(os.path.join(BK, 'idmap.json'), 'w', encoding='utf-8') as fh:
    fh.write(json.dumps(m, separators=(',', ':')))
print('books idmap rebuilt:', len(m), 'ids')
