#!/usr/bin/env python3
"""إعادة حساب manifest.withAbs بالتعريف الصحيح.

withAbs = عدد الملخصات المخزنة في data/art/abs + عدد الملخصات المدمجة جوّه
السجل نفسه (العنصر 14) لسجلات مش موجودة في الشظايا.

build/articles/ingest.py بيحسب withAbs من العنصر 14 بس، وده بيقلل الرقم
بحوالي 58 ألف كل ما يتشغّل. السكربت ده بيرجّع الرقم الصح بعد كل ingest.
"""
import gzip, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'data', 'art')
ABS = os.path.join(ART, 'abs')
MASTER = os.path.join(ART, 'articles.jsonl.gz')
MF = os.path.join(ART, 'manifest.json')

shard_dois = set()
for fn in os.listdir(ABS):
    if fn.endswith('.json.gz'):
        with gzip.open(os.path.join(ABS, fn), 'rt', encoding='utf-8') as f:
            shard_dois.update(json.load(f).keys())

inline = 0
with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        r = json.loads(line)
        if len(r) > 14 and str(r[14] or '').strip() and r[0] not in shard_dois:
            inline += 1

with_abs = len(shard_dois) + inline
mf = json.load(open(MF, encoding='utf-8'))
before = mf.get('withAbs', 0)
mf['withAbs'] = with_abs
json.dump(mf, open(MF, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps({'withAbsBefore': before, 'withAbsAfter': with_abs,
                  'shardDois': len(shard_dois), 'inline': inline,
                  'count': mf.get('count'), 'withPdf': mf.get('withPdf')}, ensure_ascii=False))
