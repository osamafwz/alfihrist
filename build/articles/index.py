#!/usr/bin/env python3
"""Build the sharded article search index from data/art/articles.jsonl.gz.

Mirrors assets/js/text.js (norm / tokenize / variants / shardKey / shardFile).

Out: data/art/ix/<hexkey>.json   {"tok": [[shard, idx, mask], ...]}
     data/art/ix/manifest.json   {"count", "files", "postings"}

mask = weight(0..15) | hasPdf<<4 | (year-1970)<<5 | lang<<12
"""
import gzip, json, os, re, subprocess, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'data', 'art')
MASTER = os.path.join(ART, 'articles.jsonl.gz')
IX = os.path.join(ART, 'ix')
LANGS = {'ar': 0, 'en': 1, 'other': 2}

DIACRITICS = re.compile('[\u064b-\u0652\u0670\u0640\u06d6-\u06ed\u08f0-\u08ff]')
MAP = {'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا', 'ۀ': 'ه', 'ة': 'ه',
       'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'گ': 'ك', 'پ': 'ب', 'چ': 'ج', 'ڤ': 'ف', 'ژ': 'ز',
       'ڭ': 'ك', 'ں': 'ن', 'ﻻ': 'لا'}
STOP = set('''في من على عن الي الى مع هذا هذه ذلك تلك التي الذي الذين اللاتي ان انه أنها أو او ثم قد كان كانت يكون تكون بين عند كل بعد قبل كما منذ حتي حتى اذا إذا لم لن هل ما لا هو هي هم هن انا أنا نحن انت أنت غير حول خلال ضمن عبر وفق حسب بشان بشأن وهي وهو وفي ومن وعلى وعن والي والى ولا وما فهو فهي تم يتم به بها له لها بهذا بهذه حيث ايضا أيضا فقط اكثر أكثر اقل أقل جدا أي اي _ the a an of and or in on for to with by from at as is are was were be been being that this these those it its not no but if then than into about over under we you they he she i do does did has have had will would can could should may might must also more most other such only own same so too very s t just don now'''.split())
PREFIX = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال']
SUFFIX = ['ات', 'ون', 'ين', 'يه', 'ها', 'هم', 'نا']
WORD = re.compile(r'[^\W_]+', re.U)


def norm(s):
    if not s:
        return ''
    t = unicodedata.normalize('NFKC', str(s))
    t = DIACRITICS.sub('', t)
    t = ''.join(MAP.get(c, c) for c in t)
    t = re.sub('[\u0660-\u0669]', lambda m: chr(ord(m.group(0)) - 0x0660 + 48), t)
    t = re.sub('[\u06f0-\u06f9]', lambda m: chr(ord(m.group(0)) - 0x06f0 + 48), t)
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


def mask(w, has_pdf, year, lang):
    try:
        y = int(year)
    except Exception:
        y = 1970
    if y < 1970 or y > 2097:
        y = 1970
    return (w & 15) | ((1 if has_pdf else 0) << 4) | ((y - 1970) << 5) | ((LANGS.get(lang, 2) & 3) << 12)


def main():
    os.makedirs(IX, exist_ok=True)
    for n in os.listdir(IX):
        os.remove(os.path.join(IX, n))

    import hashlib
    tmp = os.path.join(IX, '_postings.tsv')
    per = {}
    nrec = 0
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f, open(tmp, 'w', encoding='utf-8') as out:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            s = hashlib.md5(r[0].encode()).hexdigest()[:3]
            i = per.get(s, 0)
            per[s] = i + 1
            nrec += 1
            m_t = mask(8, r[10], r[8], r[9])
            m_a = mask(3, r[10], r[8], r[9])
            seen = {}
            for t in tokens(r[1]):
                for v in variants(t):
                    seen[v] = m_t
            for t in tokens(r[2]):
                for v in variants(t):
                    seen.setdefault(v, m_a)
            for tok, m in seen.items():
                key = tok if len(tok) <= 2 else tok[:2]
                out.write(f'{key}\t{tok}\t{s}\t{i}\t{m}\n')

    res = subprocess.run(['sort', '-S', '256M', '-T', '/tmp', '-k1,1', '-k2,2', '-o', tmp, tmp],
                         capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stderr[:400], file=sys.stderr)
        sys.exit(1)

    # شظايا كبيرة (زي كل الكلمات اللي بتبدأ بـ«ال») بتتقسم لمفاتيح أطول لحد ٥٠ كيلو،
    # والمانيفست بيقول للعميل أي مفتاح بيتقسم وعلى أي طول (زي مانيفست البحث الرئيسي).
    LIMIT = 50 * 1024
    SPLIT = []
    files = postings = 0

    def write_group(key, obj):
        nonlocal files
        payload = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
        size = len(payload.encode('utf-8'))
        if size <= LIMIT or len(key) >= 8:
            with open(os.path.join(IX, shard_file(key) + '.json'), 'w', encoding='utf-8') as o:
                o.write(payload)
            files += 1
            return
        depth = len(key) + 1
        parts = {}
        for tok, pl in obj.items():
            k = tok[:depth] if len(tok) > len(key) else tok
            parts.setdefault(k, {})[tok] = pl
        if len(parts) <= 1:
            # مفيش تقسيم ممكن (كل الكلمات بنفس طول المفتاح) — بنكتبها زي ما هي
            with open(os.path.join(IX, shard_file(key) + '.json'), 'w', encoding='utf-8') as o:
                o.write(payload)
            files += 1
            return
        SPLIT.append([key, depth])
        for k, sub in parts.items():
            write_group(k, sub)

    cur_key = None
    cur = {}
    with open(tmp, encoding='utf-8') as f:
        for line in f:
            key, tok, s, i, m = line.rstrip('\n').split('\t')
            if key != cur_key:
                if cur_key is not None:
                    write_group(cur_key, cur)
                cur_key, cur = key, {}
            cur.setdefault(tok, []).append([s, int(i), int(m)])
            postings += 1
    if cur_key is not None:
        write_group(cur_key, cur)
    os.remove(tmp)

    mf = {'count': nrec, 'files': files, 'postings': postings, 'split': SPLIT, 'updated': '2026-12-14'}
    with open(os.path.join(IX, 'manifest.json'), 'w', encoding='utf-8') as o:
        json.dump(mf, o, ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(mf, ensure_ascii=False))


if __name__ == '__main__':
    main()
