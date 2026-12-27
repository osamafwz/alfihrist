#!/usr/bin/env python3
"""Merge the Egypt ready batch (AUC digital collections + Cairo Agri) into the master.
PDF rows become full documents; image-page rows are kept as image_pages items with no download.
"""
import collections, csv, gzip, hashlib, json, os, re, sys, tempfile
from urllib.parse import urlsplit

def records(path):
    with gzip.open(path, 'rt', encoding='utf-8') as fh:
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
    if x.scheme not in ('http', 'https') or not x.hostname: return ''
    return x.netloc.lower().removeprefix('www.') + x.path.rstrip('/') + (('?' + x.query) if x.query else '')

def year_of(d):
    m = re.search(r'(1[5-9]\d\d|20\d\d)', str(d or ''))
    return int(m.group(1)) if m else None

def main(master, csv_path):
    rows = list(csv.DictReader(open(csv_path, encoding='utf-8')))
    by_url, by_dl = {}, {}
    for r in rows:
        k = key(r.get('item_url')) or key(r.get('file_url'))
        if not k: continue
        by_url[k] = r
        kd = key(r.get('file_url'))
        if kd: by_dl[kd] = r
    src = records(master); meta = next(src)
    seen, ids, n, updated = set(), set(), 0, 0
    fd, spool = tempfile.mkstemp(prefix='eg-', dir='/tmp', text=True)
    added = collections.Counter()
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        def wr(o): out.write(json.dumps(o, ensure_ascii=False, separators=(',', ':')) + '\n')
        for row in src:
            ids.add(row['id']); n += 1
            r = by_url.get(key(row.get('url'))) or by_dl.get(key(row.get('download')))
            if r:
                k = key(r.get('item_url')) or key(r.get('file_url'))
                seen.add(k); updated += 1
                if r['record_type'] == 'pdf':
                    row['file_type'] = 'full'; row['download'] = r['file_url']; row['format'] = 'application/pdf'
                else:
                    row['file_type'] = 'image_pages'
                if r.get('pages'): row['pages'] = int(r['pages']) if str(r['pages']).isdigit() else row.get('pages')
            wr(row)
        for k, r in by_url.items():
            if k in seen: continue
            title = (r.get('title') or '').strip()
            if not title: continue
            img = r['record_type'] == 'image_pages'
            rid = ('aucimg-' if img else 'aucdc-') + hashlib.sha1(k.encode()).hexdigest()[:20]
            if rid in ids: continue
            ids.add(rid)
            wr(dict(id=rid, title=title, title_en='', author='', supervisors=[],
                    year=year_of(r.get('date')), degree='', language='',
                    university='', country='مصر',
                    college=r.get('collection') or '',
                    subjects=[], url=r.get('item_url') or r.get('file_url'),
                    download='' if img else r.get('file_url'),
                    format='' if img else 'application/pdf', size_kb=0,
                    source='auc-images' if img else 'auc-dc', topic='other',
                    pages=int(r['pages']) if str(r.get('pages', '')).isdigit() else None,
                    file_type='image_pages' if img else 'full', abstract='',
                    source_record_type=r.get('record_type') or '',
                    record_type='document',
                    preview_image=r.get('first_page_image') or ''))
            added['image_pages' if img else 'pdf'] += 1
    meta['count'] = n + sum(added.values())
    stage = master + '.stage'
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as g, open(spool, encoding='utf-8') as s:
        g.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s): g.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == meta['count'], (i + 1, meta['count'])
        g.write(']}')
    os.replace(stage, master); os.unlink(spool)
    print(json.dumps(dict(before=n, updated=updated, added=dict(added), after=meta['count'])))

if __name__ == '__main__':
    main(*sys.argv[1:])
