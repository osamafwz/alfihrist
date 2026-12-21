import gzip, json, collections, subprocess, tempfile, os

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

hosts = collections.Counter()
others = []
variants = collections.Counter()
n = 0
for d in stream_records('/downloads/alfihrist/data/master/theses.json.gz'):
    u = str(d.get('university') or '')
    if 'عين شمس' not in u:
        continue
    n += 1
    variants[u] += 1
    dl = str(d.get('download') or '')
    if not dl.startswith('http'):
        hosts['(none)'] += 1
        continue
    h = dl.split('/')[2]
    hosts[h] += 1
    if 'research.asu.edu.eg' not in h and 'search.shamaa.org' not in h:
        others.append({'id': d.get('id'), 'title': (d.get('title') or '')[:90], 'host': h,
                       'download': dl, 'record_url': d.get('url'), 'source': d.get('source'),
                       'year': d.get('year'), 'uni': u})

print('records with عين شمس in university field:', n)
print('variants:', variants.most_common(6))
print('hosts:', hosts.most_common(8))
print('others:', len(others))
for o in others:
    print(json.dumps(o, ensure_ascii=False))

# صفحات الملفات التانية
for o in others:
    tmp = tempfile.mktemp(suffix='.pdf')
    subprocess.run(['curl', '-s', '-L', '-A', 'Mozilla/5.0', '--max-time', '60', '-o', tmp, o['download']],
                   capture_output=True)
    if not os.path.exists(tmp) or os.path.getsize(tmp) < 2000:
        print('DL-FAIL', o['id'])
        continue
    with open(tmp, 'rb') as fh:
        head = fh.read(4)
    pi = subprocess.run(['pdfinfo', tmp], capture_output=True, text=True)
    pages = [l.split(':')[1].strip() for l in pi.stdout.splitlines() if l.startswith('Pages:')]
    print('VERIFY', o['id'], 'is_pdf', head == b'%PDF', 'pages', pages[0] if pages else '?',
          'size_kb', round(os.path.getsize(tmp) / 1024))
    os.unlink(tmp)
