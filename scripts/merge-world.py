#!/usr/bin/env python3
"""Merge theses_world_links/verified CSV batches (Arabic headers) into the master."""
import csv, gzip, hashlib, json, os, re, sys, tempfile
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

def yr(s):
    s = str(s or '').translate(str.maketrans('٠١٢٣٤٥٦٧٨٩', '0123456789'))
    m = re.search(r'(1[89]\d\d|20\d\d)', s)
    return int(m.group(1)) if m else None

def main(master, *csvs):
    rows = []
    for p in csvs:
        with open(p, encoding='utf-8-sig', newline='') as fh:
            for r in csv.DictReader(fh):
                rows.append(r)
    by_url = {}
    for r in rows:
        k = key(r.get('رابط الملف/الصفحة')) or key(r.get('صفحة السجل'))
        if not k: continue
        by_url[k] = r
    src = records(master); meta = next(src)
    seen, ids, n = set(), set(), 0
    fd, spool = tempfile.mkstemp(dir='/tmp', text=True)
    added = 0; skipped = 0
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        for row in src:
            ids.add(row['id']); n += 1
            r = by_url.get(key(row.get('download'))) or by_url.get(key(row.get('url')))
            if r:
                seen.add(key(r.get('رابط الملف/الصفحة')) or key(r.get('صفحة السجل')))
            out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
        for k, r in by_url.items():
            if k in seen: continue
            title = (r.get('العنوان') or '').strip()
            pdf = (r.get('رابط الملف/الصفحة') or '').strip()
            if not title or not pdf: skipped += 1; continue
            rid = 'world-' + hashlib.sha1(k.encode()).hexdigest()[:20]
            if rid in ids: continue
            ids.add(rid); added += 1
            out.write(json.dumps(dict(id=rid, title=title, title_en='', author=(r.get('المؤلف') or '').strip(),
                supervisors=[], year=yr(r.get('السنة')), degree='', language=(r.get('اللغة') or '').strip(),
                university=(r.get('الجامعة/الجهة') or '').strip(), country=(r.get('البلد العربي') or '').strip(),
                college='', subjects=[s.strip() for s in re.split(r'[،,;]', r.get('التخصص') or '') if s.strip()],
                url=(r.get('صفحة السجل') or pdf), download=pdf, format='application/pdf', size_kb=0,
                source='world-links', topic='other',
                pages=int(re.sub(r'\D', '', r.get('عدد الصفحات') or '') or 0) or None,
                file_type='full', abstract='', source_record_type=(r.get('نوع التحقق') or ''),
                record_type='thesis', doi=(r.get('DOI') or '').strip()), ensure_ascii=False, separators=(',', ':')) + '\n')
    meta['count'] = n + added
    stage = master + '.stage'
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as g, open(spool, encoding='utf-8') as s:
        g.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s): g.write((',' if i else '') + line.rstrip('\n'))
        g.write(']}')
    os.replace(stage, master); os.unlink(spool)
    print(json.dumps(dict(before=n, added=added, skipped_no_pdf_or_title=skipped, after=meta['count'])))

if __name__ == '__main__':
    main(*sys.argv[1:])
