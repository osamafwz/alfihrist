import gzip, json, re, collections

def nz(s):
    s = str(s or '').lower()
    s = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', s)
    s = s.replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ٱ','ا')
    s = s.replace('ى','ي').replace('ة','ه').replace('ؤ','و').replace('ئ','ي')
    s = re.sub(r'[^\w\u0600-\u06FF]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

TERMS = {
    'specific': ['نوعيه'],
    'kg': ['رياض الاطفال', 'رياض اطفال', 'الطفوله المبكره'],
    'sport': ['التربيه الرياضيه', 'الرياضه', 'علوم الرياضه', 'التربيه البدنيه'],
    'special': ['التربيه الخاصه', 'ذوي الاحتياجات', 'الاحتياجات الخاصه'],
    'social': ['الخدمه الاجتماعيه', 'الخدمه الاجتماعية', 'الاجتماعيه'],
    'home': ['الاقتصاد المنزلي', 'الاقتصاد المنزلى', 'اقتصاد منزلي'],
}

def stream_json_records(path, marker='"records":['):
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

counts = {k: collections.Counter() for k in TERMS}
total = collections.Counter()
examples = {k: [] for k in TERMS}

# الرسائل
n = 0
for d in stream_json_records('/downloads/alfihrist/data/master/theses.json.gz'):
    n += 1
    hay = nz(' '.join(str(d.get(k) or '') for k in ('university', 'college', 'title', 'subjects')))
    for key, terms in TERMS.items():
        if any(nz(t) in hay for t in terms):
            counts[key]['theses'] += 1
            if len(examples[key]) < 2:
                examples[key].append((d.get('title', '')[:70], d.get('university', '')))
    if any(nz(t) in hay for t in TERMS['specific']):
        total['theses'] += 1
print('theses scanned', n, flush=True)

# المقالات: JSONL [doi,title,authors,journal,...]
m = 0
for a in stream_json_records('/downloads/alfihrist/data/master/art/articles.jsonl.gz'):
    m += 1
    try:
        hay = nz((a[1] or '') + ' ' + (a[3] or ''))
    except Exception:
        continue
    for key, terms in TERMS.items():
        if any(nz(t) in hay for t in terms):
            counts[key]['articles'] += 1
    if any(nz(t) in hay for t in TERMS['specific']):
        total['articles'] += 1
print('articles scanned', m, flush=True)

print('\n== الإجمالي ==')
print(dict(total))
print('\n== التفصيل ==')
for key in TERMS:
    print(key, dict(counts[key]))
print('\n== أمثلة ==')
for key in TERMS:
    for t in examples[key]:
        print(key, '|', t[0], '|', t[1][:40])
