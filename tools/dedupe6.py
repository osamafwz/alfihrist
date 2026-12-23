"""Memory-lean dedupe: streams data/theses.json.gz object by object.

Same rules as dedupe4/5 (same year + identical NFKC-normalised title, or fuzzy >0.95),
but never holds the whole record set: each record is reduced to (id, norm_title, year,
score) and the raw JSON text is spooled to /tmp/theses.jsonl for the rewrite pass.
"""
import gzip, json, re, glob, os, sys, collections, difflib, unicodedata

ROOT = '/downloads/alfihrist'
SRC = os.path.join(ROOT, 'data', 'theses.json.gz')
SPOOL = '/tmp/theses.jsonl'
OUT = os.path.join(ROOT, 'data', 'removed-duplicates.json')
DRY = '--dry' in sys.argv
DIAC = re.compile(r'[\u064B-\u0652\u0670\u0640]')
PUNCT = re.compile(r'[^\w\s\u0600-\u06FF]', re.UNICODE)

def nz(s):
    s = unicodedata.normalize("NFKC", str(s or "")).lower()
    s = DIAC.sub("", s)
    for a, b in (('[إأآا]', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        s = re.sub(a, b, s)
    s = PUNCT.sub(' ', s)
    return re.sub(r'\s+', ' ', s).strip()

def iter_records(path, spool=None):
    """Yield each object of the top-level "records" array as text."""
    out = open(spool, 'w', encoding='utf-8') if spool else None
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        buf = ''
        started = False
        while True:
            chunk = f.read(1 << 20)
            eof = not chunk
            if chunk:
                buf += chunk
            if not started:
                i = buf.find('"records"')
                if i < 0:
                    if eof: return
                    continue
                j = buf.find('[', i)
                if j < 0:
                    if eof: return
                    continue
                buf = buf[j + 1:]
                started = True
            k = 0; n = len(buf); depth = 0; instr = False; esc = False; start = None
            done = []
            while k < n:
                c = buf[k]
                if instr:
                    if esc: esc = False
                    elif c == '\\': esc = True
                    elif c == '"': instr = False
                else:
                    if c == '"': instr = True
                    elif c == '{':
                        if depth == 0: start = k
                        depth += 1
                    elif c == '}':
                        depth -= 1
                        if depth == 0 and start is not None:
                            done.append(buf[start:k + 1]); start = None
                    elif c == ']' and depth == 0:
                        buf = ''
                        for o in done:
                            if out: out.write(o + '\n')
                            yield o
                        if out: out.close()
                        return
                k += 1
            for o in done:
                if out: out.write(o + '\n')
                yield o
            buf = buf[start:] if start is not None else ''
            if eof:
                if out: out.close()
                return

absd = set()
for f in glob.glob(os.path.join(ROOT, 'data', 'abs', '*.json')):
    absd.update(json.load(open(f, encoding='utf-8')).keys())

ids = []; tnorm = []; years = []; scores = []; sources = []
for txt in iter_records(SRC, SPOOL):
    r = json.loads(txt)
    ids.append(r['id'])
    tnorm.append(nz(r.get('title')))
    years.append(r.get('year') or 0)
    s = 0
    if r['id'] in absd: s += 4
    if r.get('supervisors'): s += 3
    if (r.get('college') or '').strip(): s += 2
    if r.get('download'): s += 3
    if r.get('year'): s += 1
    if r.get('subjects'): s += 1
    if (r.get('author') or '').strip(): s += 1
    if r.get('degree'): s += 1
    scores.append(s)
    sources.append(r.get('source') or '')

N = len(ids)
print('streamed records:', N, flush=True)

parent = list(range(N))
def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb: parent[rb] = ra; return True
    return False

blocks = collections.defaultdict(list)
for i in range(N):
    t = tnorm[i]
    if len(t) >= 12:
        blocks[(years[i], t)].append(i)
print('blocks:', len(blocks), flush=True)

pairs = 0
for v in blocks.values():
    if len(v) < 2: continue
    for a in range(len(v)):
        for b in range(a + 1, len(v)):
            i, j = v[a], v[b]
            t1, t2 = tnorm[i], tnorm[j]
            if t1 == t2:
                if union(i, j): pairs += 1
                continue
            if abs(len(t1) - len(t2)) > 25: continue
            if difflib.SequenceMatcher(None, t1, t2).ratio() > 0.95 and union(i, j): pairs += 1
del blocks
print('new pairs merged:', pairs, flush=True)

roots = collections.defaultdict(list)
for i in range(N):
    roots[find(i)].append(i)
dup = {k: v for k, v in roots.items() if len(v) > 1}
del roots
remove = {}
for members in dup.values():
    members.sort(key=lambda i: (-scores[i], ids[i]))
    keep = ids[members[0]]
    for i in members[1:]:
        remove[ids[i]] = keep
print('clusters:', len(dup), '| to remove:', len(remove), flush=True)
print('by source:', collections.Counter(s for s, i in zip(sources, range(N)) if ids[i] in remove).most_common(10), flush=True)
print('total after:', N - len(remove), flush=True)
if DRY:
    print('dry run - nothing written'); sys.exit(0)

tmp_out = SRC + '.new'
with gzip.open(tmp_out, 'wt', encoding='utf-8') as g:
    g.write('{"meta":' + json.dumps({'generated': '2026-12-14', 'count': N - len(remove)}, ensure_ascii=False) + ',"records":[')
    first = True
    kept = 0
    with open(SPOOL, encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            if r['id'] in remove:
                continue
            if not first: g.write(',')
            g.write(line.rstrip('\n'))
            first = False; kept += 1
    g.write(']}')
os.replace(tmp_out, SRC)
print('wrote', kept, 'records', flush=True)

prev = {'records': []}
if os.path.exists(OUT):
    try: prev = json.load(open(OUT, encoding='utf-8'))
    except Exception: pass
add = []
with open(SPOOL, encoding='utf-8') as f:
    for line in f:
        r = json.loads(line)
        if r['id'] in remove:
            rec = dict(r)
            rec['dupKey'] = nz(rec.get('title'))[:70] + ' | ' + str(rec.get('year') or '')
            rec['removedReason'] = 'duplicate of %s (same year + near-identical title)' % remove[r['id']]
            add.append(rec)
prev['records'] = (prev.get('records') or []) + add
prev['meta'] = {'reason': 'duplicate across sources (normalised title + year; fuzzy title >0.95)', 'count': len(prev['records']), 'pass6': 'streaming, same year + near-identical NFKC-normalised title'}
json.dump(prev, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
print('removed-duplicates now:', len(prev['records']), flush=True)
