"""Apply dictionary-backed publisher transliteration to data/books/books.jsonl.gz.
Dry by default; --write rewrites the gzip in place (keep a backup first)."""
import sys, gzip, json, collections
sys.path.insert(0, 'build')
import translit

WRITE = '--write' in sys.argv
AR = translit.AR
stats = collections.Counter()
out = []
with gzip.open('data/books/books.jsonl.gz', 'rt', encoding='utf-8') as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        r = json.loads(line)
        p = str(r[3] or '')
        if p and not AR.search(p):
            ar, cv, lf = translit.pub_phrase(p)
            if cv and not lf:
                r[3] = ar
                stats['converted'] += 1
            else:
                stats['needs_review'] += 1
        else:
            stats['arabic_or_empty'] += 1
        out.append(json.dumps(r, ensure_ascii=False))
print(dict(stats))
if WRITE:
    import shutil
    shutil.copy('data/books/books.jsonl.gz', 'data/books/books.jsonl.gz.bak')
    with gzip.open('data/books/books.jsonl.gz', 'wt', encoding='utf-8') as f:
        for l in out:
            f.write(l + '\n')
    print('written', len(out), 'rows; backup at data/books/books.jsonl.gz.bak')
