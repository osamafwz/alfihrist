#!/usr/bin/env python3
"""حذف سجلات كتب بالمعرّف من المخزن + الشظايا.

    python3 build/books/remove-ids.py ids.txt

ids.txt: معرّف واحد في كل سطر. بيستخدمه نشر وقفية التراكمي لما سجل يبقى
معلّم dup_of في الملف الجديد (يعني اتشال من المجموعة).
"""
import gzip, json, os, sys, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
META = os.path.join(BK, 'meta')


def shard_of(i):
    return hashlib.md5(i.encode('utf-8')).hexdigest()[:2]


def main(path, dry_run=False):
    drop = {l.strip() for l in open(path, encoding='utf-8') if l.strip()}
    rows = {}
    total = 0
    matched = 0
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            total += 1
            if r[0] in drop:
                matched += 1
            else:
                rows[r[0]] = r
    removed = len(drop)
    if dry_run:
        print(json.dumps({'dry_run': True, 'requested': len(drop), 'found': matched, 'before': total, 'after_if_applied': len(rows)}, ensure_ascii=False))
        return

    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for i in sorted(rows):
            f.write(json.dumps(rows[i], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, MASTER)

    shards = {}
    for i in sorted(rows):
        shards.setdefault(shard_of(i), []).append(rows[i])
    for n in os.listdir(META):
        os.remove(os.path.join(META, n))
    for s, lst in shards.items():
        json.dump(lst, open(os.path.join(META, s + '.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, separators=(',', ':'))

    print(json.dumps({'requested': removed, 'after': len(rows), 'shards': len(shards)}, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1], '--dry-run' in sys.argv)
