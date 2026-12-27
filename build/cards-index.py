#!/usr/bin/env python3
"""فهرس كروت مضغوط: يقسّم بطاقات السجلات (search/docs) لشظايا صغيرة مرتّبة بالمعرّف.

المشكلة اللي بيحلها: الشظية الحالية بتلم 368 سجل (~43 كيلو مضغوط)، فـ20 كارت
نتيجة بيجيبوا ~600 كيلو. هنا كل شظية 64 سجل (~8 كيلو)، فنفس الـ20 كارت بيجيبوا ~150 كيلو.

In : search/docs/*.json(\.gz)   + search/manifest.json
Out: search/cards/<n>.json.gz  {"<id>": [حقول الكارت]}  لكل n في 0..shards-1
     search/manifest.json      + "cards": {"per": 64, "shards": N, "built": "..."}
"""
import gzip, json, os, glob, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, 'search', 'docs')
OUT = os.path.join(ROOT, 'search', 'cards')
MANIFEST = os.path.join(ROOT, 'search', 'manifest.json')
PER = 64


def load(p):
    if p.endswith('.gz'):
        with gzip.open(p) as f:
            return json.load(f)
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def main():
    os.makedirs(OUT, exist_ok=True)
    for n in os.listdir(OUT):
        os.remove(os.path.join(OUT, n))

    # نجمع كل السجلات مرة واحدة (بنستخدم .json.gz لو موجود وإلا .json)
    by_id = {}
    for p in sorted(glob.glob(os.path.join(DOCS, '*.json.gz')) + glob.glob(os.path.join(DOCS, '*.json'))):
        base = os.path.basename(p)
        if base.endswith('.json.gz') and os.path.exists(p[:-3]):
            continue  # عندنا نفس الشظية غير مضغوطة، هنقراها من .gz
        for k, v in load(p).items():
            by_id[int(k)] = v

    n_ids = sorted(by_id)
    if not n_ids:
        raise SystemExit('search/docs فاضي — مفيش كروت')
    shards = (max(n_ids) // PER) + 1
    buckets = {}
    for i in n_ids:
        buckets.setdefault(i // PER, {})[str(i)] = by_id[i]

    files = 0
    biggest = 0
    total = 0
    for n, b in buckets.items():
        data = json.dumps(b, ensure_ascii=False, separators=(',', ':')).encode()
        total += len(data)
        biggest = max(biggest, len(data))
        with open(os.path.join(OUT, str(n) + '.json.gz'), 'wb') as raw:
            with gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=9, mtime=0) as gz:
                gz.write(data)
        files += 1

    mf = json.load(open(MANIFEST, encoding='utf-8'))
    mf['cards'] = {'per': PER, 'shards': shards, 'files': files, 'built': datetime.date.today().isoformat()}
    json.dump(mf, open(MANIFEST, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    print(json.dumps({'cards': len(n_ids), 'files': files, 'per': PER,
                      'avgKB': round(total / files / 1024, 1),
                      'maxKB': round(biggest / 1024, 1)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
