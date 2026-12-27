#!/usr/bin/env python3
"""Apply harvester corrections to the article store.

  python3 build/articles/apply-fixes.py --fix-csv /downloads/asjp_fix/p*/*.csv \
      --remove-csv /downloads/ekb_remove_foreign_dois.csv

--fix-csv    : rows with id,title,authors,journal,keywords,abstract,year → matched on `asjp-<id>`;
               only the fields present (non-empty) are updated, the record is never replaced.
--remove-csv : rows with a `doi` column → the record is dropped from the index.

Streams data/art/articles.jsonl.gz once to rewrite it, then rewrites the abstract
shards (data/art/abs/<md5(doi)[:3]>.json.gz) for every abstract it changes.
"""
import argparse, csv, glob, gzip, hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'data', 'art')
MASTER = os.path.join(ART, 'articles.jsonl.gz')
ABS = os.path.join(ART, 'abs')

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ingest import clean, clean_abs, shard_of  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fix-csv', nargs='*', default=[])
    ap.add_argument('--remove-csv', default='')
    a = ap.parse_args()

    fixes = {}
    files = []
    for pat in a.fix_csv:
        files.extend(sorted(glob.glob(pat)))
    for p in files:
        with open(p, encoding='utf-8-sig', newline='') as fh:
            for row in csv.DictReader(fh):
                i = clean(row.get('id'))
                if not i:
                    continue
                o = fixes.setdefault('asjp-' + i, {})
                for k in ('title', 'authors', 'journal', 'keywords', 'year'):
                    v = clean(row.get(k))
                    if v:
                        o[k] = v
                ab = clean_abs(row.get('abstract'))
                if ab:
                    o['abstract'] = ab
    print('fix csvs', len(files), 'records', len(fixes), flush=True)

    drop = set()
    if a.remove_csv:
        with open(a.remove_csv, encoding='utf-8-sig', newline='') as fh:
            for row in csv.DictReader(fh):
                d = clean(row.get('doi')).lower()
                if d:
                    drop.add(d)
    print('drop dois', len(drop), flush=True)

    tmp = MASTER + '.tmp'
    kept = removed = touched = 0
    abs_by_shard = {}
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f, gzip.open(tmp, 'wt', encoding='utf-8') as out:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            doi = str(r[0])
            if doi.lower() in drop:
                removed += 1
                continue
            fx = fixes.get(doi)
            if fx:
                ch = False
                if fx.get('title') and r[1] != fx['title']:
                    r[1] = fx['title']; ch = True
                if fx.get('authors') and r[2] != fx['authors']:
                    r[2] = fx['authors']; ch = True
                if fx.get('journal') and r[3] != fx['journal']:
                    r[3] = fx['journal']; ch = True
                if fx.get('year'):
                    y = fx['year'][:4]
                    if y != str(r[8] or ''):
                        r[8] = y; ch = True
                if fx.get('abstract'):
                    s = shard_of(doi)
                    abs_by_shard.setdefault(s, {})[doi] = fx['abstract']
                    if len(r) > 14:
                        r[14] = 1
                    ch = True
                if ch:
                    touched += 1
            out.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
            kept += 1
    os.replace(tmp, MASTER)
    print('kept', kept, 'removed', removed, 'touched', touched, flush=True)

    n = 0
    for s, items in abs_by_shard.items():
        p = os.path.join(ABS, s + '.json.gz')
        cur = {}
        if os.path.exists(p):
            with gzip.open(p, 'rt', encoding='utf-8') as f:
                cur = json.load(f)
        changed = False
        for doi, ab in items.items():
            prev = cur.get(doi)
            if prev is not None and len(prev) >= len(ab):
                continue
            cur[doi] = ab
            changed = True
            n += 1
        if changed:
            with gzip.open(p + '.tmp', 'wt', encoding='utf-8', compresslevel=6) as f:
                json.dump(cur, f, ensure_ascii=False, separators=(',', ':'))
            os.replace(p + '.tmp', p)
    print('abstracts written', n, 'shards', len(abs_by_shard), flush=True)

    # manifest counts
    mf_path = os.path.join(ART, 'manifest.json')
    with open(mf_path, encoding='utf-8') as f:
        mf = json.load(f)
    mf['count'] = kept
    with_pdf = 0
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            if len(r) > 10 and r[10]:
                with_pdf += 1
    mf['withPdf'] = with_pdf
    with open(mf_path, 'w', encoding='utf-8') as f:
        json.dump(mf, f, ensure_ascii=False, separators=(',', ':'))
    print('manifest count', mf['count'], 'withPdf', mf['withPdf'], flush=True)


if __name__ == '__main__':
    main()
