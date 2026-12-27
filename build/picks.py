import gzip, json, random, sys, os, html
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tools'))
from reader import iter_records

ROOT = os.path.join(os.path.dirname(__file__), '..')
N = 60

# سجل جانبي لتاريخ الإضافة (id -> YYYY-MM-DD). مش حقل في السجل، ومش بنية جديدة.
LEDGER = {}
try:
    LEDGER = json.load(open(os.path.join(ROOT, 'data', 'added-ledger.json'), encoding='utf-8'))
except Exception:
    LEDGER = {}


def recent(gen, make, n=N):
    rows = []
    for item in gen:
        rec = make(item)
        if not rec:
            continue
        d = LEDGER.get(rec.get('_id') or '')
        if not d:
            continue
        rows.append((d, rec))
    rows.sort(key=lambda x: x[0], reverse=True)
    out = []
    for _, rec in rows[:n]:
        rec.pop('_id', None)
        out.append(rec)
    return out
random.seed()

def esc(s):
    return html.escape(str(s or ''), quote=True)

def clean(s, n=180):
    return ' '.join(str(s or '').split())[:n]

def card(url, title, meta, tags):
    spans = ''.join('<span>%s</span>' % esc(m) for m in meta if m)
    tg = ''.join('<span class="tag">%s</span>' % esc(t) for t in tags if t)
    return ('<li class="record"><div><h3><a href="%s" dir="auto">%s</a></h3>'
            '<p class="record-meta">%s</p><div class="tags">%s</div></div>'
            '<a class="open-record" href="%s" aria-label="افتح">←</a></li>'
            % (esc(url), esc(title), spans, tg, esc(url)))

def reservoir(gen, make, n=N):
    out = []; seen = 0
    for item in gen:
        seen += 1
        rec = make(item)
        if not rec: continue
        if len(out) < n: out.append(rec)
        else:
            j = random.randrange(seen)
            if j < n: out[j] = rec
    return out

def books():
    def gen():
        with gzip.open(os.path.join(ROOT, 'data/books/books.jsonl.gz'), 'rt', encoding='utf-8') as f:
            for line in f:
                try: yield json.loads(line)
                except Exception: continue
    def make(a):
        if not isinstance(a, list) or len(a) < 3 or not a[0]: return None
        t = clean(a[1], 160)
        if not t: return None
        u = 'book.html?id=' + a[0]
        meta = [clean(a[2], 70), clean(a[3], 40), clean(a[5], 12)]
        tags = ['كتاب'] + ([clean(a[6], 20)] if len(a) > 6 and a[6] else [])
        return {'k': t, 'h': card(u, t, meta, tags), '_id': a[0]}
    return recent(gen(), make)

def theses():
    def gen():
        for txt in iter_records(os.path.join(ROOT, 'data/theses.json.gz')):
            try: yield json.loads(txt)
            except Exception: continue
    def make(r):
        t = clean(r.get('title'), 160)
        if not t or not r.get('id'): return None
        u = 'thesis.html?id=' + r['id']
        meta = [clean(r.get('author'), 60), clean(r.get('university'), 60), clean(r.get('year'), 8)]
        tags = ['رسالة'] + ([clean(r.get('degree'), 20)] if r.get('degree') else [])
        return {'k': t, 'h': card(u, t, meta, tags), '_id': r['id']}
    return recent(gen(), make)

def articles():
    def gen():
        with gzip.open(os.path.join(ROOT, 'data/art/articles.jsonl.gz'), 'rt', encoding='utf-8') as f:
            for line in f:
                try: yield json.loads(line)
                except Exception: continue
    def make(a):
        if not isinstance(a, list) or len(a) < 12 or not a[0]: return None
        t = clean(a[1], 160)
        if not t: return None
        u = 'article.html?doi=' + a[0]
        meta = [clean(a[2], 60), clean(a[3], 70), clean(a[8], 8)]
        tags = ['مقالة']
        return {'k': t, 'h': card(u, t, meta, tags), '_id': a[0]}
    return recent(gen(), make)

def magazines():
    data = json.load(open(os.path.join(ROOT, 'data/art/journals.json'), encoding='utf-8'))
    rows = []
    for it in data:
        name, cnt = (it[0], it[1]) if isinstance(it, list) else (it.get('name'), it.get('count'))
        if not name: continue
        u = 'articles.html?journal=' + name
        d = LEDGER.get('journal:' + name)
        if not d:
            continue
        rows.append((d, {'k': clean(name, 120), 'h': card(u, name, ['{:,.0f} مقالة'.format(float(cnt or 0))], ['مجلة'])}))
    rows.sort(key=lambda x: x[0], reverse=True)
    return [r for _, r in rows[:N]]

out = {'books': books(), 'theses': theses(), 'articles': articles(), 'magazines': magazines()}
p = os.path.join(ROOT, 'data/picks.json')
json.dump(out, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('picks:', {k: len(v) for k, v in out.items()}, 'bytes', os.path.getsize(p))
