#!/usr/bin/env python3
"""Merge a repository batch whose records carry no file_type, by record/pdf URL."""
import argparse, collections, gzip, hashlib, json, os, re, tempfile
from urllib.parse import urlsplit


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


def key(u):
    x = urlsplit((u or '').strip())
    if x.scheme not in ('http', 'https') or not x.hostname:
        return ''
    return x.netloc.lower().removeprefix('www.') + x.path.rstrip('/') + (('?' + x.query) if x.query else '')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('master'); ap.add_argument('batch')
    ap.add_argument('--source', required=True); ap.add_argument('--university', required=True)
    ap.add_argument('--country', default=''); ap.add_argument('--record-type', default='thesis')
    ap.add_argument('--file-type', default='unverified'); ap.add_argument('--collection', default='')
    a = ap.parse_args()
    rows = json.load(open(a.batch, encoding='utf-8'))
    by_rec = {}
    for r in rows:
        title = (r.get('title') or '').strip()
        rk, pk = key(r.get('record_url')), key(r.get('pdf'))
        if not (title and rk and pk):
            continue
        if rk in by_rec: raise SystemExit('duplicate record key in batch: ' + rk)
        by_rec[rk] = (r, pk)
    src = records(a.master); meta = next(src)
    seen, existing = set(), set()
    fd, spool = tempfile.mkstemp(prefix='batch-', dir='/tmp', text=True)
    updated = 0
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        def wr(row): out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
        n = 0
        for row in src:
            existing.add(row['id']); n += 1
            rk = key(row.get('url'))
            if rk in by_rec:
                r, pk = by_rec[rk]
                seen.add(rk); updated += 1
                row['download'] = r['pdf']; row['format'] = 'application/pdf'
                if r.get('pdf_pages'): row['pages'] = r['pdf_pages']
                if r.get('abstract'): row['abstract'] = r['abstract']
                row['source_record_type'] = r.get('degree') or ''
            wr(row)
        assert n == meta['count'], (n, meta['count'])
        fresh = [(rk, r, pk) for rk, (r, pk) in by_rec.items() if rk not in seen]
        for rk, r, pk in fresh:
            rid = a.source + '-' + hashlib.sha1(rk.encode()).hexdigest()[:20]
            assert rid not in existing
            yr = str(r.get('year') or '')
            wr({'id': rid, 'title': r['title'].strip(), 'title_en': r.get('title_en') or '',
                'author': r.get('author') or '', 'supervisors': [],
                'year': int(yr) if re.fullmatch(r'\d{4}', yr) else None,
                'degree': '', 'language': r.get('language') or '',
                'university': a.university, 'country': a.country,
                'college': r.get('department') or r.get('college') or '', 'subjects': [],
                'url': r['record_url'], 'download': r['pdf'], 'format': 'application/pdf',
                'size_kb': 0, 'source': a.source, 'topic': 'other',
                'pages': r.get('pdf_pages') or '', 'file_type': a.file_type,
                'record_type': a.record_type, 'collection': a.collection or a.university,
                'abstract': r.get('abstract') or '', 'source_record_type': r.get('degree') or ''})
    meta['count'] = n + len(fresh)
    fd, stage = tempfile.mkstemp(prefix='theses.batch-', suffix='.stage', dir=os.path.dirname(a.master))
    os.close(fd)
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as out, open(spool, encoding='utf-8') as s:
        out.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s):
            out.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == meta['count']
        out.write(']}')
    os.replace(stage, a.master); os.unlink(spool)
    print(json.dumps({'before': n, 'batch': len(by_rec), 'matched': updated, 'added': len(fresh), 'after': meta['count']}))


if __name__ == '__main__':
    main()
