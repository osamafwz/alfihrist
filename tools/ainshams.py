import gzip, json, collections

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

seen = 0
keys = collections.Counter()
sample = None
urlhosts = collections.Counter()
pages = collections.Counter()
for d in stream_records('/downloads/alfihrist/data/master/theses.json.gz'):
    if str(d.get('university') or '').strip() != 'جامعة عين شمس':
        continue
    seen += 1
    for k in d.keys():
        keys[k] += 1
    if sample is None:
        sample = d
    u = str(d.get('download') or '')
    try:
        urlhosts[u.split('/')[2]] += 1
    except Exception:
        urlhosts['(none)'] += 1
    for pk in ('pages', 'page_count', 'num_pages', 'file_pages'):
        if pk in d:
            pages[pk] += 1

print('ain shams records', seen)
print('keys', dict(keys))
print('hosts', urlhosts.most_common(6))
print('page fields', dict(pages))
print('sample', json.dumps(sample, ensure_ascii=False)[:700])
