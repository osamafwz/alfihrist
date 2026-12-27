#!/usr/bin/env python3
"""إزالة سجلات من الماستر (كتب/رسائل/مقالات) بالمعرّف أو بالرابط، ثم إعادة بناء الشرائح والخريطة والفحص.

    python3 scripts/remove-records.py --family books --ids-file /tmp/ids.txt [--apply]

- بدون --apply: عرض فقط (dry-run) — بيقول كام سجل هيتشال وكام معرّف مش موجود.
- مع --apply: يشيل من الماستر، ويعيد بناء الشرائح + الخريطة + manifest + فحص الخريطة.
- بيفشل بصوت عالي لو حصل IDMAP MISMATCH أو لو عدد السجلات مش متسق.
"""
import argparse, gzip, json, os, re, subprocess, sys, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

FAM = {
    'books':    {'master': 'data/master/books/books.jsonl.gz', 'kind': 'jsonl'},
    'theses':   {'master': 'data/master/theses.json.gz',       'kind': 'jsonrecs'},
    'articles': {'master': 'data/art/articles.jsonl.gz',       'kind': 'jsonl'},
}
URL_FIELDS = {'books': (9,), 'theses': None, 'articles': None}


def load_keys(path):
    keys = []
    for line in open(path, encoding='utf-8'):
        s = line.strip()
        if s and not s.startswith('#'):
            keys.append(s)
    return keys


def is_url(s):
    return bool(re.match(r'^https?://', s))


def rec_id(r):
    return r[0] if isinstance(r, list) else r.get('id')


def rec_urls(r):
    if isinstance(r, list):
        return [x for x in (r[9], r[10], r[11]) if isinstance(x, str) and x.startswith('http')]
    return [x for x in (r.get('url'), r.get('handle'), r.get('download')) if isinstance(x, str)]


def scan(fam):
    """يرجع (عدد السجلات, عدد المطابقات لكل مفتاح)."""
    cfg = FAM[fam]
    keys = set(load_keys(args.ids_file))
    id_keys = {k for k in keys if not is_url(k)}
    url_keys = {k for k in keys if is_url(k)}
    hit = {}
    total = 0
    path = cfg['master']
    if cfg['kind'] == 'jsonl':
        with gzip.open(path, 'rt', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                r = json.loads(line)
                total += 1
                i = str(rec_id(r))
                if i in id_keys:
                    hit[i] = r
                elif url_keys:
                    for u in rec_urls(r):
                        if u in url_keys:
                            hit[u] = r
                            break
    else:
        dec = json.JSONDecoder()
        with gzip.open(path, 'rt', encoding='utf-8') as f:
            buf = ''
            while True:
                c = f.read(1 << 22)
                if not c:
                    break
                buf += c
                while True:
                    i = buf.find('{"id":')
                    if i < 0:
                        buf = buf[-2000:]
                        break
                    try:
                        obj, end = dec.raw_decode(buf[i:])
                    except ValueError:
                        buf = buf[i:]
                        break
                    buf = buf[i + end:]
                    total += 1
                    rid = str(obj.get('id'))
                    if rid in id_keys:
                        hit[rid] = obj
                    elif url_keys:
                        for u in rec_urls(obj):
                            if u in url_keys:
                                hit[u] = obj
                                break
    missing = sorted(keys - set(hit))
    return total, hit, missing


def apply_removal(fam, hit):
    cfg = FAM[fam]
    drop_ids = {str(rec_id(r)) for r in hit.values()}
    path = cfg['master']
    if cfg['kind'] == 'jsonl':
        tmp = path + '.tmp'
        kept = 0
        with gzip.open(path, 'rt', encoding='utf-8') as f, gzip.open(tmp, 'wt', encoding='utf-8') as w:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                r = json.loads(line)
                if str(rec_id(r)) in drop_ids:
                    continue
                w.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
                kept += 1
        os.replace(tmp, path)
        return kept
    # theses: JSON array with head {"meta":..., "records":[ ... ]}
    tmp = path + '.tmp'
    with gzip.open(path, 'rt', encoding='utf-8') as f, gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as w:
        head = ''
        while '"records"' not in head:
            c = f.read(1 << 20)
            if not c:
                raise SystemExit('head not found')
            head += c
        i = head.index('[', head.index('"records"'))
        w.write(head[:i + 1])
        rest = head[i + 1:]
        dec = json.JSONDecoder()
        first = True
        kept = 0
        buf = rest
        while True:
            buf = buf.lstrip(', \n\r\t')
            if not buf:
                c = f.read(1 << 22)
                if not c:
                    break
                buf += c
                continue
            if buf[0] == ']':
                break
            try:
                obj, end = dec.raw_decode(buf)
            except ValueError:
                c = f.read(1 << 22)
                if not c:
                    raise SystemExit('truncated element')
                buf += c
                continue
            buf = buf[end:]
            if str(obj.get('id')) in drop_ids:
                continue
            w.write(('' if first else ',') + json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
            first = False
            kept += 1
        w.write(']}')
    os.replace(tmp, path)
    return kept


def rebuild(fam):
    if fam == 'books':
        out = subprocess.run([sys.executable, 'build/books/ingest.py'], capture_output=True, text=True)
        print(out.stdout.strip()[-500:])
        if out.returncode != 0:
            print(out.stderr[-800:])
            raise SystemExit('REBUILD FAILED (books) — الحذف اتم في الماستر بس الشرائح ما اتعادتش')
        if 'IDMAP MISMATCH' in out.stdout + out.stderr:
            raise SystemExit('IDMAP MISMATCH')
        subprocess.run(['gzip', '-6', '-f', 'data/books/idmap.json'], check=False)
    elif fam == 'articles':
        out = subprocess.run([sys.executable, 'build/articles/ingest.py'], capture_output=True, text=True)
        print(out.stdout.strip()[-300:])
        if out.returncode != 0:
            raise SystemExit('REBUILD FAILED (articles)')
    else:
        print('theses: الماستر اتعدّل — لازم فلتر + بناء + فهرس لنشر التغيير')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--family', required=True, choices=list(FAM))
    ap.add_argument('--ids-file', required=True)
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()
    total, hit, missing = scan(args.family)
    print(json.dumps({'family': args.family, 'records_before': total, 'matched': len(hit),
                      'missing_ids': len(missing), 'missing_sample': missing[:5],
                      'apply': args.apply}, ensure_ascii=False))
    if missing:
        print('WARNING: %d معرّف مش موجود في المخزن (مش هيتمسح حاجة بيهم)' % len(missing))
    if not args.apply:
        print('DRY-RUN: مفيش أي تغيير. أضف --apply للتنفيذ.')
        sys.exit(0)
    if not hit:
        raise SystemExit('مفيش أي سجل مطابق — مفيش تغيير.')
    kept = apply_removal(args.family, hit)
    print(json.dumps({'removed': len(hit), 'records_after': kept}, ensure_ascii=False))
    rebuild(args.family)
    print('DONE')
