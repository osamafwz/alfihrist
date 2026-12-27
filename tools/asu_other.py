import gzip, json

def stream_records(path, marker='"records":['):
    dec = json.JSONDecoder()
    f = gzip.open(path, 'rt', encoding='utf-8')
    buf = f.read(4000)
    k = buf.find(marker)
    buf = buf[k + len(marker):]
    while True:
        chunk = f.read(1 << 20)
        if chunk:
            buf += chunk
        i = 0
        while True:
            while i < len(buf) and buf[i] in ' \n\r\t,':
                i += 1
            if i >= len(buf):
                buf = ''
                break
            if buf[i] == ']':
                return
            try:
                obj, end = dec.raw_decode(buf, i)
            except ValueError:
                buf = buf[i:]
                break
            i = end
            yield obj
        if not chunk:
            return

out = []
for d in stream_records('/downloads/alfihrist/data/master/theses.json.gz'):
    if str(d.get('university') or '').strip() != 'جامعة عين شمس':
        continue
    u = str(d.get('download') or '')
    if not u.startswith('http'):
        continue
    host = u.split('/')[2]
    if host == 'research.asu.edu.eg':
        continue
    out.append({
        'id': d.get('id'), 'title': (d.get('title') or '')[:80], 'host': host,
        'download': u, 'url': d.get('url'), 'source': d.get('source'),
        'year': d.get('year'), 'degree': d.get('degree'), 'size_kb': d.get('size_kb'),
        'format': d.get('format'), 'language': d.get('language'), 'college': (d.get('college') or '')[:40]
    })

print('count', len(out))
for r in out:
    print(json.dumps(r, ensure_ascii=False))
