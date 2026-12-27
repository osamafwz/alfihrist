import gzip, json, collections, re

def stream_records(path, marker='"records":['):
    dec = json.JSONDecoder()
    f = gzip.open(path, 'rt', encoding='utf-8')
    buf = f.read(4000)
    k = buf.find(marker)
    if k < 0:
        f.seek(0)
        for line in f:
            line = line.strip()
            if line:
                try:
                    yield json.loads(line)
                except Exception:
                    continue
        return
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

EG = {'مصر', 'egypt', 'مصر ', 'جمهورية مصر العربية', 'arab republic of egypt'}
unis = collections.Counter()
countries = collections.Counter()
total = 0
eg = 0
for d in stream_records('/downloads/alfihrist/data/master/theses.json.gz'):
    total += 1
    c = str(d.get('country') or '').strip()
    countries[c] += 1
    if c.lower() in EG or c == 'مصر':
        eg += 1
        u = str(d.get('university') or '').strip() or '(بدون جامعة)'
        unis[u] += 1

print('theses total', total)
print('egypt', eg)
print('top countries', countries.most_common(8))
print('--- universities', len(unis))
for u, n in unis.most_common(40):
    print(f'{u}\t{n}')
