#!/usr/bin/env python3
"""Search index for the books family (same shard format as the articles index).

Out: data/books/ix/<hexkey>.json  {"tok": [[shard, idx, mask], ...]}
     data/books/ix/manifest.json
mask = weight(0..15) | hasPdf<<4 | lang<<5
"""
import gzip, json, os, re, subprocess, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
MASTER = os.path.join(BK, 'books.jsonl.gz')
IX = os.path.join(BK, 'ix')

DIACRITICS = re.compile('[\u064b-\u0652\u0670\u0640\u06d6-\u06ed\u08f0-\u08ff]')
MAP = {'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا', 'ۀ': 'ه', 'ة': 'ه',
       'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'گ': 'ك', 'پ': 'ب', 'چ': 'ج', 'ڤ': 'ف', 'ژ': 'ز',
       'ڭ': 'ك', 'ں': 'ن', 'ﻻ': 'لا'}
STOP = set('''في من على عن الي الى مع هذا هذه ذلك تلك التي الذي الذين ان انه أو او ثم قد كان كانت يكون تكون بين عند كل بعد قبل كما منذ حتي حتى اذا لم لن هل ما لا هو هي هم هن انا نحن انت غير حول خلال ضمن عبر وفق حسب بشان وهي وهو وفي ومن وعلى وعن ولا وما فهو فهي تم يتم به بها له لها حيث ايضا أيضا فقط اكثر أكثر اقل أقل جدا أي اي _ the a an of and or in on for to with by from at as is are was were be been being that this these those it its not no but if then than into about over under we you they he she i do does did has have had will would can could should may might must also more most other such only own same so too very s t just don now'''.split())
PREFIX = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال']
SUFFIX = ['ات', 'ون', 'ين', 'يه', 'ها', 'هم', 'نا']
WORD = re.compile(r'[^\W_]+', re.U)


def norm(s):
    if not s:
        return ''
    t = unicodedata.normalize('NFKC', str(s))
    t = DIACRITICS.sub('', t)
    t = ''.join(MAP.get(c, c) for c in t)
    # ACO titles are romanised with combining marks (Miṣr, Midḥat): fold them to ASCII
    t = unicodedata.normalize('NFD', t)
    t = ''.join(c for c in t if not unicodedata.combining(c))
    t = unicodedata.normalize('NFC', t)
    return t.lower()


def tokens(text):
    for raw in WORD.findall(norm(text)):
        if len(raw) < 2 or raw in STOP:
            continue
        yield raw


def variants(tok):
    out = [tok]
    for p in PREFIX:
        if tok.startswith(p) and len(tok) - len(p) >= 3:
            out.append(tok[len(p):])
            break
    for b in list(out):
        for s in SUFFIX:
            if b.endswith(s) and len(b) - len(s) >= 4:
                out.append(b[:len(b) - len(s)])
                break
    return out


def shard_file(key):
    return '_'.join(format(ord(c), 'x') for c in key)


def write_shard(path, obj):
    """كتابة الشظية مضغوطة (gzip) بصيغة ثابتة — الصفحة بتجيب .json.gz مباشرة."""
    import gzip as _gz
    data = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with open(path, 'wb') as raw:
        with _gz.GzipFile(fileobj=raw, mode='wb', compresslevel=9, mtime=0) as gz:
            gz.write(data)


def main():
    os.makedirs(IX, exist_ok=True)
    for n in os.listdir(IX):
        os.remove(os.path.join(IX, n))
    import hashlib
    tmp = os.path.join(IX, '_postings.tsv')
    per, nrec = {}, 0
    # خرائط الأعمال: shard -> [work id لكل سجل] — بنحطها جوه الـposting عشان عدّ الأعمال
    # يبقى من غير أي طلب زيادة وقت البحث (كان بيعمل 185 طلب صغير للكلمة الشائعة).
    WORK = {}
    wdir = os.path.join(BK, 'work')
    if os.path.isdir(wdir):
        for n in os.listdir(wdir):
            if not n.endswith('.json'):
                continue
            try:
                with open(os.path.join(wdir, n), encoding='utf-8') as fh:
                    WORK[n[:-5]] = json.load(fh)
            except Exception:
                pass
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f, open(tmp, 'w', encoding='utf-8') as out:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            s = hashlib.md5(r[0].encode()).hexdigest()[:2]
            i = per.get(s, 0)
            per[s] = i + 1
            nrec += 1
            has_pdf = 1 if (r[10] or r[11]) else 0
            seen = {}
            for t in tokens(r[1]):
                for v in variants(t):
                    seen[v] = 8
            for t in tokens(r[2]):
                for v in variants(t):
                    seen.setdefault(v, 3)
            for t in tokens(r[8]):
                for v in variants(t):
                    seen.setdefault(v, 2)
            wmap = WORK.get(s)
            wid = -1
            if isinstance(wmap, list) and i < len(wmap) and wmap[i] is not None:
                try:
                    wid = int(wmap[i])
                except Exception:
                    wid = -1
            for tok, w in seen.items():
                key = tok if len(tok) <= 2 else tok[:2]
                out.write(f'{key}\t{tok}\t{s}\t{i}\t{w | (has_pdf << 4)}\t{wid}\n')
    res = subprocess.run(['sort', '-S', '128M', '-T', '/tmp', '-k1,1', '-k2,2', '-o', tmp, tmp],
                         capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stderr[:300], file=sys.stderr)
        sys.exit(1)
    cur_key, cur, files, postings = None, {}, 0, 0
    with open(tmp, encoding='utf-8') as f:
        for line in f:
            parts = line.rstrip('\n').split('\t')
            key, tok, s, i, m = parts[0], parts[1], parts[2], parts[3], parts[4]
            wid = int(parts[5]) if len(parts) > 5 else -1
            if key != cur_key:
                if cur_key is not None:
                    write_shard(os.path.join(IX, shard_file(cur_key) + '.json.gz'), cur)
                    files += 1
                cur_key, cur = key, {}
            cur.setdefault(tok, []).append([s, int(i), int(m), wid])
            postings += 1
    if cur_key is not None:
        write_shard(os.path.join(IX, shard_file(cur_key) + '.json.gz'), cur)
        files += 1
    os.remove(tmp)
    import datetime
    # تقسيم الشظايا الكبيرة (ال، وا…) على ٣ حروف — نفس اللي بيعمله build.mjs لفهرس الرسائل
    LIMIT = 220 * 1024
    split = []
    files = 0
    for n in sorted(os.listdir(IX)):
        if not n.endswith('.json.gz') or n.startswith('manifest'):
            continue
        key = ''.join(chr(int(x, 16)) for x in n[:-8].split('_'))
        if len(key) != 2:
            files += 1
            continue
        with gzip.open(os.path.join(IX, n)) as fh:
            obj = json.load(fh)
        raw = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode()
        if len(raw) <= LIMIT:
            files += 1
            continue
        groups = {}
        for tok, post in obj.items():
            groups.setdefault(tok[:3], {})[tok] = post
        for k3, b3 in groups.items():
            write_shard(os.path.join(IX, shard_file(k3) + '.json.gz'), b3)
            files += 1
        os.remove(os.path.join(IX, n))
        split.append([key, 3])
    mf = {'count': nrec, 'files': files, 'postings': postings, 'split': sorted(split, key=lambda x: -len(x[0])), 'updated': datetime.date.today().isoformat()}
    json.dump(mf, open(os.path.join(IX, 'manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(mf, ensure_ascii=False))


if __name__ == '__main__':
    main()
