#!/usr/bin/env python3
"""Merge the AUC digital-collections export by item/file URL, keeping archive items as documents."""
import csv, gzip, hashlib, json, os, re, sys, tempfile
from urllib.parse import urlsplit
sys.path.insert(0, 'scripts')
from record_types import classify


def key(u):
    x = urlsplit((u or '').strip())
    if x.scheme not in ('http', 'https') or not x.hostname:
        return ''
    return x.netloc.lower() + x.path.rstrip('/')


def records(file):
    with gzip.open(file, 'rt', encoding='utf-8') as fh:
        buf = fh.read(1 << 20)
        start = buf.index('[', buf.index('"records"'))
        meta = json.loads(buf[:start].rstrip().removesuffix(':').rsplit(',', 1)[0] + '}')['meta']
        yield meta
        pos = start + 1
        dec = json.JSONDecoder()
        while True:
            while pos < len(buf) and buf[pos] in ' ,\r\n\t': pos += 1
            if pos < len(buf) and buf[pos] == ']': return
            try:
                if pos == len(buf): raise ValueError
                row, pos = dec.raw_decode(buf, pos)
            except ValueError:
                chunk = fh.read(1 << 20)
                if not chunk: raise RuntimeError('truncated master')
                buf, pos = buf[pos:] + chunk, 0
            else:
                yield row


def main(master, path):
    batch = {}
    with open(path, encoding='utf-8-sig', newline='') as fh:
        for r in csv.DictReader(fh):
            title = (r['title'] or '').strip()
            k = key(r['item_url']) or key(r['file_url'])
            if not (title and k):
                continue
            if k in batch:
                raise SystemExit('duplicate key ' + k)
            batch[k] = r
    src = records(master); meta = next(src)
    seen, existing = set(), set()
    updated = 0
    fd, spool = tempfile.mkstemp(prefix='aucdc-', dir='/tmp', text=True)
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        def wr(row): out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
        n = 0
        for row in src:
            existing.add(row['id']); n += 1
            for cand in (key(row.get('url')), key(row.get('download'))):
                if cand and cand in batch:
                    r = batch[cand]; seen.add(cand); updated += 1
                    row['record_type'] = classify(r['collection'], r['title'])
                    row['collection'] = r['collection']
                    row['file_type'] = 'full' if r['record_type'] == 'pdf' else 'image_pages'
                    row['pages'] = r['pages']
                    if r['record_type'] == 'pdf':
                        row['download'] = r['file_url']; row['format'] = 'application/pdf'
                    break
            wr(row)
        assert n == meta['count'], (n, meta['count'])
        fresh = [(k, r) for k, r in batch.items() if k not in seen]
        for k, r in fresh:
            rid = 'aucdc-' + hashlib.sha1(k.encode()).hexdigest()[:20]
            assert rid not in existing
            yr = (r['date'] or '')[:4]
            wr({'id': rid, 'title': r['title'].strip(), 'title_en': r['title'].strip(), 'author': '',
                'supervisors': [], 'year': int(yr) if yr.isdigit() else None, 'degree': '',
                'language': 'ar' if re.search(r'[\u0600-\u06ff]', r['title']) else 'en',
                'university': 'الجامعة الأمريكية بالقاهرة', 'country': 'مصر',
                'college': r['collection'], 'subjects': [],
                'url': r['item_url'] or r['file_url'], 'download': r['file_url'],
                'format': 'application/pdf' if r['record_type'] == 'pdf' else 'text/html',
                'size_kb': 0, 'source': 'auc-dc', 'topic': 'other', 'pages': r['pages'],
                'file_type': 'full' if r['record_type'] == 'pdf' else 'image_pages', 'record_type': classify(r['collection'], r['title']),
                'collection': r['collection']})
    meta['count'] = n + len(fresh)
    fd, stage = tempfile.mkstemp(prefix='theses.aucdc-', suffix='.stage', dir=os.path.dirname(master))
    os.close(fd)
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as out, open(spool, encoding='utf-8') as s:
        out.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s):
            out.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == meta['count']
        out.write(']}')
    os.replace(stage, master); os.unlink(spool)
    print(json.dumps({'before': n, 'batch': len(batch), 'matched': updated, 'added': len(fresh), 'after': meta['count']}))


if __name__ == '__main__':
    main(*sys.argv[1:])
