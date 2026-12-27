#!/usr/bin/env python3
"""Merge the AUB publish-safe list: matched rows get their verified file_type;
AUB rows not on the safe list are marked restricted (kept in master, not published)."""
import csv, gzip, json, os, sys, tempfile
from urllib.parse import urlsplit

def records(path):
    with gzip.open(path, 'rt', encoding='utf-8') as fh:
        buf = fh.read(1 << 20)
        start = buf.index('[', buf.index('"records"'))
        meta = json.loads(buf[:start].rstrip().removesuffix(':').rsplit(',', 1)[0] + '}')['meta']
        yield meta
        pos = start + 1; dec = json.JSONDecoder()
        while True:
            while pos < len(buf) and buf[pos] in ' ,\r\n\t': pos += 1
            if pos < len(buf) and buf[pos] == ']': return
            try:
                if pos == len(buf): raise ValueError
                row, pos = dec.raw_decode(buf, pos)
            except ValueError:
                ch = fh.read(1 << 20)
                if not ch: raise RuntimeError('truncated')
                buf, pos = buf[pos:] + ch, 0
            else: yield row

def key(u):
    x = urlsplit((u or '').strip())
    if x.scheme not in ('http', 'https') or not x.hostname: return ''
    return x.netloc.lower().removeprefix('www.') + x.path.rstrip('/')

def main(master, safe_csv):
    rows = list(csv.DictReader(open(safe_csv, encoding='utf-8-sig')))
    safe = {}
    for r in rows:
        k = key(r.get('record_url')) or key(r.get('pdf'))
        if k: safe[k] = r
    src = records(master); meta = next(src)
    fd, spool = tempfile.mkstemp(dir='/tmp', text=True)
    n = marked = updated = 0
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        for row in src:
            n += 1
            if (row.get('source') or '') == 'aub':
                k = key(row.get('url')) or key(row.get('download'))
                r = safe.get(k)
                if r:
                    row['file_type'] = r.get('file_type') or row.get('file_type')
                    if r.get('pages'): row['pages'] = int(r['pages']) if str(r['pages']).isdigit() else row.get('pages')
                    if r.get('pdf'): row['download'] = r['pdf']
                    row.pop('restricted', None)
                    updated += 1
                else:
                    row['file_type'] = 'restricted'
                    row['restricted'] = True
                    marked += 1
            out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
    stage = master + '.stage'
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as g, open(spool, encoding='utf-8') as s:
        g.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s): g.write((',' if i else '') + line.rstrip('\n'))
        g.write(']}')
    os.replace(stage, master); os.unlink(spool)
    print(json.dumps(dict(rows=n, aub_safe_updated=updated, aub_restricted_marked=marked, safe_rows_in_file=len(safe))))

if __name__ == '__main__':
    main(*sys.argv[1:])
