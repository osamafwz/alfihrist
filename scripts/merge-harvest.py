#!/usr/bin/env python3
"""Merge harvest batch files (record_url/pdf schema) into the master in one pass."""
import collections, gzip, hashlib, json, os, re, sys, tempfile
from urllib.parse import urlsplit

TLD_COUNTRY = {'dz': 'الجزائر', 'ma': 'المغرب', 'tn': 'تونس', 'jo': 'الأردن', 'lb': 'لبنان',
               'eg': 'مصر', 'ae': 'الإمارات', 'sa': 'السعودية', 'qa': 'قطر', 'kw': 'الكويت', 'sd': 'السودان'}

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
    x = urlsplit(u or '')
    if x.scheme not in ('http', 'https') or not x.hostname: return ''
    m = re.search(r'/bitstreams?/([0-9a-fA-F-]{36})(?:/|$)', x.path)
    if m: return 'bitstream:' + m.group(1).lower()
    return x.hostname.lower() + x.path.rstrip('/') + (('?' + x.query) if x.query else '')

def src_of(path):
    b = os.path.basename(path)
    b = re.sub(r'-[0-9a-f]{8}\.json$', '', b)
    b = re.sub(r'_master.*$|_part\d+.*$|_batch\d+.*$', '', b)
    b = re.sub(r'_\d+$', '', b)
    return b or 'harvest'

def record_type(r):
    d = str(r.get('degree') or '').strip().casefold()
    if re.search(r'thesis|master|phd|doctor|ماجستير|دكتوراه|مذكرة', d): return 'thesis'
    return 'other'

def main(master, *parts):
    rows = []
    per = collections.Counter()
    for p in parts:
        s = src_of(p)
        data = json.load(open(p, encoding='utf-8'))
        for r in data:
            r['_src'] = s
            rows.append(r)
        per[s] += len(data)
    by_url, by_pdf, skipped = {}, {}, 0
    for r in rows:
        ku, kp = key(r.get('record_url')), key(r.get('pdf'))
        if not ku: skipped += 1; continue
        by_url[ku] = r
        if kp: by_pdf[kp] = r
    source = records(master)
    meta = next(source)
    seen, ids = set(), set()
    updated = n = 0
    added = collections.Counter()
    fd, spool = tempfile.mkstemp(prefix='harv-', dir='/tmp', text=True)
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        def wr(row): out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
        for row in source:
            ids.add(row['id']); n += 1
            a, b = by_url.get(key(row.get('url'))), by_pdf.get(key(row.get('download')))
            r = a or b
            if r:
                k = key(r.get('record_url'))
                if k in seen: pass
                seen.add(k)
                updated += 1
                row['file_type'] = r.get('file_type') or row.get('file_type')
                row.pop('file_type_ar', None)
                if r.get('pages'): row['pages'] = r['pages']
                row['download'] = r['pdf']
                row['format'] = 'application/pdf'
            wr(row)
        fresh = [r for k, r in by_url.items() if k not in seen and (r.get('title') or r.get('title_en') or '').strip()]
        missing_title = sum(1 for k, r in by_url.items() if k not in seen) - len(fresh)
        for r in fresh:
            k = key(r['record_url'])
            rid = r['_src'] + '-' + hashlib.sha1(k.encode()).hexdigest()[:20]
            if rid in ids: rid = rid[:-4] + hashlib.sha1((k + 'x').encode()).hexdigest()[:4]
            ids.add(rid)
            host = (urlsplit(r.get('record_url') or '').hostname or '')
            tld = host.rsplit('.', 1)[-1].lower()
            yr = str(r.get('year') or '').strip()
            univ = (r.get('publisher') or r.get('university') or '').strip()
            wr(dict(id=rid, title=(r.get('title') or r.get('title_en') or '').strip(), title_en=r.get('title_en') or '',
                    author=r.get('author') or '', supervisors=r.get('advisor') or [], year=int(yr) if re.fullmatch(r'\d{4}', yr) else None,
                    degree=str(r.get('degree') or ''), language=r.get('language') or '', university=univ,
                    country=TLD_COUNTRY.get(tld, ''), college=r.get('dept') or r.get('department') or r.get('college') or '',
                    subjects=r.get('subjects') or ([r['subject']] if r.get('subject') else []),
                    url=r['record_url'], download=r['pdf'], format='application/pdf', size_kb=0, source=r['_src'],
                    topic='other', pages=r.get('pages') or r.get('pdf_pages'), file_type=r.get('file_type') or 'unverified',
                    abstract=r.get('abstract') or '', source_record_type=str(r.get('degree') or '').strip(),
                    record_type=record_type(r)))
            added[r['_src']] += 1
    meta['count'] = n + len(fresh)
    stage = master + '.stage'
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as out, open(spool, encoding='utf-8') as s:
        out.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s): out.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == meta['count'], (i + 1, meta['count'])
        out.write(']}')
    with gzip.open(stage, 'rt', encoding='utf-8') as chk:
        head = chk.read(200)
        assert str(meta['count']) in head, head[:120]
    os.replace(stage, master)
    os.unlink(spool)
    print(json.dumps(dict(before=n, updated=updated, added=len(fresh), missing_title=missing_title,
                          skipped_no_url=skipped, after=meta['count'], per_source_added=dict(added),
                          incoming_per_source=dict(per)), ensure_ascii=False))

if __name__ == '__main__':
    main(*sys.argv[1:])
