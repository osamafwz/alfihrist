import gzip, json, os, re, glob, html

ROOT = os.path.join(os.path.dirname(__file__), '..')

DIACRITICS = re.compile('[\u064B-\u0652\u0670\u0640\u06D6-\u06ED\u08F0-\u08FF]')
MAP = {'أ':'ا','إ':'ا','آ':'ا','ٱ':'ا','ٲ':'ا','ٳ':'ا','ۀ':'ه','ة':'ه','ى':'ي','ئ':'ي','ؤ':'و',
       'گ':'ك','پ':'ب','چ':'ج','ڤ':'ف','ژ':'ز','ڭ':'ك','ں':'ن','ﻻ':'لا'}

def norm(s):
    if not s: return ''
    t = str(s)
    t = DIACRITICS.sub('', t)
    t = ''.join(MAP.get(c, c) for c in t)
    t = re.sub('[\u0660-\u0669]', lambda m: str(ord(m.group(0)) - 0x0660), t)
    t = re.sub('[\u06F0-\u06F9]', lambda m: str(ord(m.group(0)) - 0x06F0), t)
    return t.lower()

def clean_title(t):
    t = html.unescape(str(t or ''))
    return re.sub(r'[\s=:،,.;·\-–—]+$', '', t, flags=re.U).strip()

def group_key(title, author):
    t = clean_title(title)
    m = re.match(r'^(.*?)\s*[:：]\s*(.+)$', t, flags=re.S)
    main = m.group(1).strip() if m else t
    tt = re.sub(r'\s+', '', norm(main))
    aa = re.sub(r'\s+', '', norm(str(author or '').split(';')[0].split(',')[0].split('،')[0]))
    return (tt or re.sub(r'\s+', '', norm(t))) + '|' + aa

outdir = os.path.join(ROOT, 'data/books/work')
os.makedirs(outdir, exist_ok=True)
for f in glob.glob(os.path.join(outdir, '*.json')) + glob.glob(os.path.join(outdir, '*.json.gz')):
    os.remove(f)

meta = sorted(glob.glob(os.path.join(ROOT, 'data/books/meta/*.json*')))
total_rows = 0; total_works = 0
for mp in meta:
    shard = os.path.basename(mp).split('.')[0]
    opener = gzip.open if mp.endswith('.gz') else open
    with opener(mp, 'rt', encoding='utf-8') as fh:
        rows = json.load(fh)
    keys = {}
    ids = []
    for b in rows:
        if isinstance(b, dict):
            title, author = b.get('title'), b.get('author')
        elif isinstance(b, list):
            title = b[1] if len(b) > 1 else ''
            author = b[2] if len(b) > 2 else ''
        else:
            title, author = '', ''
        k = group_key(title, author)
        if k not in keys: keys[k] = len(keys)
        ids.append(keys[k])
    json.dump(ids, open(os.path.join(outdir, shard + '.json'), 'w'), separators=(',', ':'))
    total_rows += len(rows); total_works += len(keys)
print('books work index:', total_rows, 'rows,', total_works, 'works,', len(meta), 'shards')
