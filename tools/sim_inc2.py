"""Memory-lean incremental similarity: streams data/theses.json.gz twice (df pass,
matrix pass) instead of loading every record dict. Same output format as sim_inc.py."""
import gzip, json, os, re, glob, math, sys
import numpy as np
from scipy import sparse

ROOT = '/downloads/alfihrist'
SIM = os.path.join(ROOT, 'data', 'sim')
SHARDS = 256
K = 6
NEW_MIN = 0.08
OLD_MIN = 0.30
BATCH = 200

AR_DIAC = re.compile(r'[\u064B-\u0652\u0670\u0640]')
STOP = set('''من في على الى إلى عن مع هذا هذه ذلك التي الذي الذين ما لا أن ان إن او أو ثم قد كل بعد قبل بين عند حتى هو هي هم كان كانت يكون تكون دراسة رسالة ماجستير دكتوراه جامعة كلية قسم بحث تحليل مقارن اثر أثر دور تطبيق تطوير واقع تقييم
the of and in for a an on to with by study analysis research thesis university college department master doctoral effect role evaluation assessment towards toward case review
le la les des du de et en pour par une un sur dans au aux étude etude analyse recherche these thèse université faculte faculté département
'''.split())

def norm_ar(s):
    s = AR_DIAC.sub('', s)
    for a, b in (('[إأآا]', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        s = re.sub(a, b, s)
    return s

def tokens(rec):
    parts = [(rec.get('title') or '')] * 2 + [(rec.get('title_en') or '')] * 2
    parts.append(rec.get('college') or '')
    parts.append(' '.join(rec.get('subjects') or []))
    parts.append(rec.get('topic') or '')
    parts.append(rec.get('university') or '')
    text = norm_ar(' '.join(parts).lower())
    out = []
    for t in re.findall(r'[0-9a-z\u0600-\u06FF]+', text):
        if len(t) < 3 or t.isdigit() or t in STOP:
            continue
        out.append(t)
    return out

def trim(s, n):
    s = re.sub(r'\s+', ' ', str(s or '')).strip()
    return s if len(s) <= n else s[:n].rstrip() + '…'

def _load(p):
    raw = open(p, 'rb').read(2)
    if raw == b'\x1f\x8b':
        with gzip.open(p, 'rt', encoding='utf-8') as fh:
            return json.load(fh)
    with open(p, encoding='utf-8') as fh:
        return json.load(fh)

def _dump(obj, p):
    with gzip.open(p, 'wt', encoding='utf-8', compresslevel=9) as fh:
        json.dump(obj, fh, ensure_ascii=False)

def hash_id(s):
    h = 0
    for c in s:
        h = (h * 31 + ord(c)) % 100003
    return h % SHARDS

sys.path.insert(0, '/tmp')
from dedupe6 import iter_records

def main():
    SRC = os.path.join(ROOT, 'data', 'theses.json.gz')
    topics = {t['slug']: t['name'] for t in json.load(open(os.path.join(ROOT, 'data', 'topics.json'), encoding='utf-8'))['topics']}

    df = {}
    N = 0
    for txt in iter_records(SRC):
        r = json.loads(txt)
        N += 1
        for t in set(tokens(r)):
            df[t] = df.get(t, 0) + 1
    maxdf = max(50, int(0.05 * N))
    items = sorted([(t, c) for t, c in df.items() if 2 <= c <= maxdf], key=lambda kv: -kv[1])
    vocab = {t: i for i, (t, c) in enumerate(items)}
    idf = np.array([math.log((1 + N) / (1 + c)) + 1 for t, c in items], dtype=np.float32)
    del df, items
    print('records', N, 'vocab', len(vocab), flush=True)

    ids = []
    meta = {}
    rows, cols, vals = [], [], []
    i = -1
    for txt in iter_records(SRC):
        r = json.loads(txt)
        i += 1
        rid = r['id']
        ids.append(rid)
        meta[rid] = (trim(r.get('title'), 52), trim(r.get('university'), 18), r.get('year') or 0, topics.get(r.get('topic'), ''))
        tf = {}
        for t in tokens(r):
            j = vocab.get(t)
            if j is not None:
                tf[j] = tf.get(j, 0) + 1
        for j, c in tf.items():
            rows.append(i); cols.append(j); vals.append(1 + math.log(c))
    X = sparse.csr_matrix((vals, (rows, cols)), shape=(N, len(vocab)), dtype=np.float32)
    del rows, cols, vals
    X = X.multiply(idf[None, :]).tocsr()
    norms = np.sqrt(X.multiply(X).sum(axis=1)).A.ravel()
    norms[norms == 0] = 1
    X = sparse.diags(1 / norms).dot(X).tocsr()
    XT = X.T.tocsr()
    print('matrix', X.shape, 'nnz', X.nnz, flush=True)

    have = set()
    for f in glob.glob(os.path.join(SIM, '*.json')):
        have.update(_load(f).keys())
    fresh = [i for i, rid in enumerate(ids) if rid not in have]
    print('already have neighbours', len(have), '| new to score', len(fresh), flush=True)
    if not fresh:
        print('nothing to do', flush=True); return

    shard_cache = {}
    dirty = set()

    def shard(i):
        if i not in shard_cache:
            p = os.path.join(SIM, f'{i}.json')
            shard_cache[i] = _load(p) if os.path.exists(p) else {}
        return shard_cache[i]

    def entry(nid, score):
        t, u, y, tp = meta[nid]
        return [nid, t, u, y, tp, round(float(score), 3)]

    added = 0; updated_old = 0
    for start in range(0, len(fresh), BATCH):
        chunk = fresh[start:start + BATCH]
        S = (X[chunk] @ XT).toarray()
        for row, gi in enumerate(chunk):
            rid = ids[gi]
            scores = S[row]
            scores[gi] = 0
            cand = np.argpartition(-scores, min(K * 4, N - 1))[:K * 4]
            cand = cand[scores[cand] >= NEW_MIN]
            cand = cand[np.argsort(-scores[cand])][:K]
            out = [entry(ids[j], scores[j]) for j in cand]
            if out:
                shard(hash_id(rid))[rid] = out
                dirty.add(hash_id(rid))
                added += 1
            strong = np.argpartition(-scores, min(K * 4, N - 1))[:K * 4]
            strong = strong[(scores[strong] >= OLD_MIN) & (strong != gi)]
            for j in strong[:K]:
                oid = ids[j]
                sh = shard(hash_id(oid))
                cur = sh.get(oid)
                if cur is None:
                    continue
                cur.append(entry(rid, scores[j]))
                cur.sort(key=lambda e: -e[5])
                del cur[K:]
                if any(e[0] == rid for e in cur):
                    dirty.add(hash_id(oid)); updated_old += 1
        if (start // BATCH) % 10 == 0:
            print('scored', start + len(chunk), 'of', len(fresh), flush=True)

    for i in dirty:
        _dump(shard_cache[i], os.path.join(SIM, f'{i}.json'))
    print(f'new records with neighbours {added} | old records updated {updated_old} | shards written {len(dirty)}', flush=True)

if __name__ == '__main__':
    main()
