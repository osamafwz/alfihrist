import gzip, json, subprocess, tempfile, os, collections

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

urls = []
hosts = collections.Counter()
count = 0
for d in stream_records('/downloads/alfihrist/data/master/theses.json.gz'):
    if str(d.get('university') or '').strip() != 'جامعة عين شمس':
        continue
    count += 1
    u = str(d.get('download') or '')
    if u.startswith('http'):
        hosts[u.split('/')[2]] += 1
        if len(urls) < 6 and 'research.asu.edu.eg' in u:
            urls.append(u)
    else:
        hosts['(none)'] += 1

print('records', count)
print('hosts', hosts.most_common(5))

for u in urls:
    tmp = tempfile.mktemp(suffix='.pdf')
    subprocess.run(['curl', '-s', '-L', '--max-time', '40', '-A', 'Mozilla/5.0', '-o', tmp, u], capture_output=True)
    if not os.path.exists(tmp) or os.path.getsize(tmp) < 1000:
        print('fail', u[:70])
        continue
    p = subprocess.run(['pdfinfo', tmp], capture_output=True, text=True)
    pages = ''
    for line in p.stdout.splitlines():
        if line.startswith('Pages:'):
            pages = line.split(':')[1].strip()
    print('pages', pages, '|', os.path.getsize(tmp), 'bytes |', u[:70])
    os.unlink(tmp)
