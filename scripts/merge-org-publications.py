#!/usr/bin/env python3
"""Merge verified organisation publications as documents (never theses)."""
import argparse, collections, csv, gzip, hashlib, json, os, re, tempfile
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
    if x.scheme not in ('http', 'https') or not x.hostname or x.username or x.password:
        return ''
    return x.netloc.lower().removeprefix('www.') + x.path.rstrip('/') + (('?' + x.query) if x.query else '')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('master')
    ap.add_argument('csv')
    a = ap.parse_args()
    rows, skipped = [], 0
    with open(a.csv, encoding='utf-8-sig', newline='') as fh:
        for r in csv.DictReader(fh):
            title = (r['title'] or '').strip()
            pdf = key(r['pdf_url']); rec = key(r['record_url'])
            pages = (r['pages'] or '').strip()
            if not title or not pdf or not pages.isdigit() or int(pages) <= 0:
                skipped += 1
                continue
            rows.append({'title': title, 'org': (r['source_org'] or '').strip(),
                         'author': (r['author'] or '').strip(), 'year': (r['year'] or '').strip()[:4],
                         'lang': (r['language'] or '').strip(), 'pages': int(pages),
                         'pdf': r['pdf_url'].strip(), 'record': r['record_url'].strip(),
                         'pdf_key': pdf, 'record_key': rec})
    assert len({r['pdf_key'] for r in rows}) == len(rows), 'duplicate pdf key in batch'
    src = records(a.master); meta = next(src)
    seen_pdf, seen_rec, existing = set(), set(), set()
    updated = 0
    fd, spool = tempfile.mkstemp(prefix='orgpub-', dir='/tmp', text=True)
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        def wr(row):
            out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
        n = 0
        for row in src:
            existing.add(row['id']); n += 1
            pk, rk = key(row.get('download')), key(row.get('url'))
            if pk in {r['pdf_key'] for r in rows}:
                updated += 1
                seen_pdf.add(pk)
            if rk: seen_rec.add(rk)
            wr(row)
        assert n == meta['count'], (n, meta['count'])
        fresh = [r for r in rows if r['pdf_key'] not in seen_pdf]
        for r in fresh:
            rid = 'org-' + hashlib.sha1(r['pdf_key'].encode()).hexdigest()[:20]
            assert rid not in existing
            wr({'id': rid, 'title': r['title'], 'title_en': '', 'author': r['author'], 'supervisors': [],
                'year': int(r['year']) if re.fullmatch(r'\d{4}', r['year']) else None,
                'degree': '', 'language': r['lang'] or '', 'university': r['org'], 'country': '',
                'college': r['org'], 'subjects': [], 'url': r['record'], 'download': r['pdf'],
                'format': 'application/pdf', 'size_kb': 0, 'source': 'org-pubs', 'topic': 'other',
                'pages': r['pages'], 'file_type': 'full', 'record_type': 'document',
                'collection': 'منشورات ' + r['org'] if r['org'] else 'منشورات المنظمات'})
    meta['count'] = n + len(fresh)
    fd, stage = tempfile.mkstemp(prefix='theses.org-', suffix='.stage', dir=os.path.dirname(a.master))
    os.close(fd)
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as out, open(spool, encoding='utf-8') as s:
        out.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s):
            out.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == meta['count']
        out.write(']}')
    os.replace(stage, a.master)
    os.unlink(spool)
    print(json.dumps({'before': n, 'batch_rows': len(rows), 'skipped_incomplete': skipped,
                      'matched_existing_pdf': updated, 'added': len(fresh), 'after': meta['count'],
                      'orgs': dict(collections.Counter(r['org'] for r in fresh).most_common(8))}))


if __name__ == '__main__':
    main()
