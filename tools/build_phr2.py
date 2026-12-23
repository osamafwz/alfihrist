import gzip, json, re, os

PHRASES = ['التعليم عن بعد','التعلم عن بعد','التعليم الالكتروني','التعلم الالكتروني',
 'التعلم المقلوب','الفصل المقلوب','الصف المقلوب','الذكاء الاصطناعي','التحصيل الدراسي',
 'التحصيل الاكاديمي','التفكير التاملي','الواقع المعزز','الواقع الافتراضي','التعلم التعاوني',
 'التعلم النشط','التفكير الناقد','المناهج الدراسيه','الاداء الاكاديمي']

def nz(s):
    s = (s or '').lower()
    s = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', s)
    s = s.replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ٱ','ا')
    s = s.replace('ى','ي').replace('ة','ه').replace('ؤ','و').replace('ئ','ي')
    s = re.sub(r'[^\w\u0600-\u06FF]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

NP = [(p, nz(p)) for p in PHRASES]
out = {p: [] for p in PHRASES}
MAXPER = 150

def add(phrase, rec):
    lst = out[phrase]
    if len(lst) < MAXPER:
        lst.append(rec)
    else:
        oldest = min(range(len(lst)), key=lambda i: lst[i].get('year') or 0)
        if (rec.get('year') or 0) > (lst[oldest].get('year') or 0):
            lst[oldest] = rec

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

def thesis_rec(d):
    ab = d.get('abstract') or ''
    if not ab and isinstance(d.get('abstract_ar'), str):
        ab = d['abstract_ar']
    return {'id': d.get('id',''), 'title': d.get('title',''), 'author': d.get('author',''),
            'year': int(d.get('year') or 0) if str(d.get('year') or '').isdigit() else 0,
            'uni': d.get('university',''), 'deg': d.get('degree',''), 'kind': 'thesis',
            'lang': 'ar' if re.search(r'[\u0600-\u06FF]', d.get('title','') or '') else 'en',
            'abs': re.sub(r'\s+', ' ', str(ab))[:900]}

def art_rec(a):
    try:
        ab = a[10] if len(a) > 10 and isinstance(a[10], str) else ''
        return {'id': a[0], 'title': a[1] or '', 'author': a[2] or '',
                'year': int(a[8]) if str(a[8]).isdigit() else 0,
                'uni': a[3] or '', 'deg': '', 'kind': 'article',
                'lang': 'ar' if re.search(r'[\u0600-\u06FF]', a[1] or '') else 'en',
                'abs': re.sub(r'\s+', ' ', ab)[:900]}
    except Exception:
        return None

def scan(path, maker):
    n = 0
    withabs = 0
    for d in stream_records(path):
        rec = maker(d)
        n += 1
        if rec and rec.get('title'):
            if rec.get('abs'):
                withabs += 1
            nt = nz(rec['title'])
            for p, np_ in NP:
                if np_ in nt:
                    add(p, rec)
    return n, withabs

t, ta = scan('/downloads/alfihrist/data/master/theses.json.gz', thesis_rec)
print('theses', t, 'with abstract', ta, flush=True)
a, aa = scan('/downloads/alfihrist/data/master/art/articles.jsonl.gz', art_rec)
print('articles', a, 'with abstract', aa, flush=True)

tot = 0
for p in PHRASES:
    out[p].sort(key=lambda r: (r.get('year') or 0), reverse=True)
    w = sum(1 for r in out[p] if r.get('abs'))
    tot += w
    print(p, len(out[p]), 'with-abs', w)
print('total rows with abs', tot)
json.dump(out, open('/downloads/alkashaf/phr_index.json','w',encoding='utf-8'), ensure_ascii=False)
print('bytes', os.path.getsize('/downloads/alkashaf/phr_index.json'))
