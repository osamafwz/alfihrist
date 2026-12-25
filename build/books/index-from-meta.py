#!/usr/bin/env python3
"""Rebuild data/books/ix from the PUBLISHED meta shards.

The old index was built from data/books/books.jsonl.gz (the whole master, 866k rows),
so its [shard, index] refs pointed at master positions, while the page reads
data/books/meta/<shard>.json (69,859 verified rows). Every ref landed on the wrong
record. This builds the index over exactly the rows the page reads.
"""
import gzip, json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
META = os.path.join(BK, 'meta')
IX = os.path.join(BK, 'ix')

DIACRITICS = re.compile('[\u064b-\u0652\u0670\u0640\u06d6-\u06ed\u08f0-\u08ff]')
MAP = {'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا', 'ۀ': 'ه', 'ة': 'ه',
       'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'گ': 'ك', 'پ': 'ب', 'چ': 'ج', 'ڤ': 'ف', 'ژ': 'ز',
       'ڭ': 'ك', 'ں': 'ن', 'ﻻ': 'لا'}
STOP = set('''في من على عن الي الى مع هذا هذه ذلك تلك التي الذي الذين ان انه أو او ثم قد كان كانت يكون تكون بين عند كل بعد قبل كما منذ حتي حتى اذا لم لن هل ما لا هو هي هم هن انا نحن انت غير حول خلال ضمن عبر وفق حسب بشان وهي وهو وفي ومن وعلى وعن ولا وما فهو فهي تم يتم به بها له لها حيث ايضا أيضا فقط اكثر أكثر اقل أقل جدا أي اي _ the a an of and or in on for to with by from at as is are was were be been being that this these those it its not no but if then than into about over under we you they he she i do does did has have had will would can could should may might must also more most other such only own same so too very s t just don now'''.split())
PREFIX = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال']
SUFFIX = ['ات', 'ون', 'ين', 'ان', 'ها', 'هم', 'ه', 'ي', 'ة']

def norm(s):
    s = unicodedata.normalize('NFKC', s or '')
    s = DIACRITICS.sub('', s)
    return ''.join(MAP.get(c, c) for c in s).lower()

def tokens(s):
    for raw in re.split(r'[^0-9a-z\u0600-\u06FF]+', norm(s)):
        if len(raw) < 2 or raw in STOP:
            continue
        yield raw

def variants(tok):
    out = [tok]
    for p in PREFIX:
        if tok.startswith(p) and len(tok) - len(p) >= 3:
            out.append(tok[len(p):]); break
    for b in list(out):
        for s in SUFFIX:
            if b.endswith(s) and len(b) - len(s) >= 4:
                out.append(b[:len(b) - len(s)]); break
    return out

def shard_file(key):
    return '_'.join(format(ord(c), 'x') for c in key)

def write_shard(path, obj):
    # نكتب النسختين: .json عادي (المسار اللي العميل بيستخدمه لو فك الضغط فشل) + .json.gz
    data = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with open(path, 'wb') as raw:
        raw.write(data)
    with open(path + '.gz', 'wb') as raw:
        with gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=9, mtime=0) as gz:
            gz.write(data)

def main():
    import tempfile, datetime
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_NOFILE, (4096, resource.getrlimit(resource.RLIMIT_NOFILE)[1]))
    except Exception:
        pass
    os.makedirs(IX, exist_ok=True)
    for n in os.listdir(IX):
        os.remove(os.path.join(IX, n))
    tmpd = tempfile.mkdtemp(prefix='bix-')
    fh = {}            # key -> file handle (الترحيل على القرص بدل الذاكرة)
    keyset = set()
    nrec = 0
    names = sorted(os.listdir(META))
    gzset = {fn[:-8] for fn in names if fn.endswith('.json.gz')}
    for fn in names:
        if fn.endswith('.json.gz'):
            shard = fn[:-8]
            with gzip.open(os.path.join(META, fn), 'rt', encoding='utf-8') as f:
                rows = json.load(f)
        elif fn.endswith('.json') and fn[:-5] not in gzset:
            shard = fn[:-5]
            rows = json.load(open(os.path.join(META, fn), encoding='utf-8'))
        else:
            continue
        for i, r in enumerate(rows):
            nrec += 1
            has_pdf = 1 if ((len(r) > 10 and r[10]) or (len(r) > 11 and r[11])) else 0
            seen = {}
            for t in tokens(r[1] if len(r) > 1 else ''):
                for v in variants(t): seen[v] = 8
            for t in tokens(r[2] if len(r) > 2 else ''):
                for v in variants(t): seen.setdefault(v, 3)
            for t in tokens(r[8] if len(r) > 8 else ''):
                for v in variants(t): seen.setdefault(v, 2)
            for tok, w in seen.items():
                key = tok if len(tok) <= 2 else tok[:2]
                h = fh.get(key)
                if h is None:
                    if len(fh) >= 300:            # سقف الملفات المفتوحة: نقفل الكل ويتفتح تاني عند الحاجة (وضع إضافة)
                        for k2 in list(fh):
                            fh.pop(k2).close()
                    keyset.add(key)
                    h = fh[key] = open(os.path.join(tmpd, shard_file(key) + '.tsv'), 'a', encoding='utf-8')
                h.write('%s\t%s\t%d\t%d\n' % (tok, shard, i, w | (has_pdf << 4)))
    for h in fh.values():
        h.close()
    files = 0; total = 0
    for key in sorted(keyset):
        obj = {}
        with open(os.path.join(tmpd, shard_file(key) + '.tsv'), encoding='utf-8') as f:
            for line in f:
                tok, shard, i, mask = line.rstrip('\n').split('\t')
                obj.setdefault(tok, []).append([shard, int(i), int(mask), -1])
        write_shard(os.path.join(IX, shard_file(key) + '.json'), obj)
        files += 1
        total += sum(len(v) for v in obj.values())
        del obj
        os.remove(os.path.join(tmpd, shard_file(key) + '.tsv'))
    import shutil as _sh; _sh.rmtree(tmpd, ignore_errors=True)
    mf = {'count': nrec, 'files': files, 'records': nrec, 'keys': files, 'postings': total, 'split': [],
          'updated': datetime.date.today().isoformat()}
    json.dump(mf, open(os.path.join(IX, 'manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(json.dumps(mf, ensure_ascii=False))

if __name__ == '__main__':
    main()
