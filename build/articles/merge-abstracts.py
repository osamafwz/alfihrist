#!/usr/bin/env python3
"""Merge abstract-only CSVs (doi,abstract[,language]) into the article store.

Updates data/art/abs/<shard>.json.gz (lazy abstracts, keyed by doi), flips the
has_abs flag in data/art/articles.jsonl.gz and refreshes manifest.withAbs.
Idempotent: a second run reports updated=0. Never writes an empty abstract.

Usage: python3 build/articles/merge-abstracts.py --csv f1.csv f2.csv [--dry]
"""
import argparse, csv, gzip, json, os, sys, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'data', 'art')
MASTER = os.path.join(ART, 'articles.jsonl.gz')
ABS = os.path.join(ART, 'abs')

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ingest import clean_abs, clean, shard_of  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', nargs='+', required=True)
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()

    recs = {}
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            recs[r[0]] = r

    want = {}          # doi -> cleaned abstract (last non-empty wins)
    rows = empty = nodoi = 0
    for p in a.csv:
        with open(p, encoding='utf-8-sig', newline='') as fh:
            for row in csv.DictReader(fh):
                rows += 1
                doi = clean(row.get('doi')).lower()
                if not doi:
                    nodoi += 1
                    continue
                ab = clean_abs(row.get('abstract'))
                if not ab:
                    empty += 1
                    continue
                want[doi] = ab

    unmatched = [d for d in want if d not in recs]
    matched = {d: ab for d, ab in want.items() if d in recs}

    by_shard = {}
    for doi, ab in matched.items():
        by_shard.setdefault(shard_of(doi), {})[doi] = ab

    updated = unchanged = 0
    touched = []
    for s, items in by_shard.items():
        path = os.path.join(ABS, s + '.json.gz')
        cur = {}
        if os.path.exists(path):
            with gzip.open(path, 'rt', encoding='utf-8') as f:
                cur = json.load(f)
        changed = False
        for doi, ab in items.items():
            prev = cur.get(doi)
            if prev is not None and len(prev) >= len(ab):
                unchanged += 1
                continue
            cur[doi] = ab
            updated += 1
            changed = True
        if changed:
            touched.append(s)
            if not a.dry:
                tmp = path + '.tmp'
                with gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as f:
                    json.dump(cur, f, ensure_ascii=False, separators=(',', ':'))
                os.replace(tmp, path)

    # عدد الملخصات الحقيقي = عدد المدخلات في شظايا data/art/abs (مش أعلام master،
    # اللي كانت أصلاً مش متسقة: 60,627 علم مقابل 682 ملخص على القرص).
    def count_abs():
        n = 0
        for fn in os.listdir(ABS):
            if not fn.endswith('.json.gz'):
                continue
            with gzip.open(os.path.join(ABS, fn), 'rt', encoding='utf-8') as f:
                n += len(json.load(f))
        return n

    # عدد المقالات اللي عندها ملخص فعلي = ملخصات مخزنة في الشظايا + ملخصات مدمجة جوّه
    # السجل نفسه (دفعات ASJP بتحمل الملخص في العنصر 14، مش في data/art/abs).
    shard_dois = set()
    for fn in os.listdir(ABS):
        if not fn.endswith('.json.gz'):
            continue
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

    mf_path = os.path.join(ART, 'manifest.json')
    with open(mf_path, encoding='utf-8') as f:
        mf = json.load(f)
    before = mf.get('withAbs', 0)
    if not a.dry and mf.get('withAbs') != with_abs:
        mf['withAbs'] = with_abs
        with open(mf_path, 'w', encoding='utf-8') as f:
            json.dump(mf, f, ensure_ascii=False, separators=(',', ':'))

    print(json.dumps({
        'files': [os.path.basename(p) for p in a.csv],
        'rows': rows, 'uniqueDois': len(want), 'matched': len(matched),
        'updated': updated, 'unchanged': unchanged, 'emptyAbstract': empty,
        'noDoi': nodoi, 'unmatched': len(unmatched),
        'shardsTouched': len(touched),
        'withAbsBefore': before, 'withAbsAfter': with_abs, 'dry': a.dry,
    }, ensure_ascii=False))
    if unmatched:
        print('unmatched sample:', [d[:60] for d in unmatched[:5]])


if __name__ == '__main__':
    main()
