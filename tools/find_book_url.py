import gzip, sys, json

needle = sys.argv[1].encode()
path = sys.argv[2] if len(sys.argv) > 2 else '/downloads/alfihrist/data/master/books/books.jsonl.gz'
hits = 0
carry = b''
shown = 0
with gzip.open(path, 'rb') as f:
    while True:
        c = f.read(1 << 22)
        if not c:
            break
        b = carry + c
        if needle in b:
            for line in b.split(b'\n'):
                if needle in line:
                    hits += 1
                    if shown < 5:
                        try:
                            r = json.loads(line)
                            print('HIT', r[0], '|', r[1][:60], '|', r[9][:60], '|', r[10][:80])
                        except Exception:
                            print('HIT(raw)', line[:200])
                        shown += 1
        carry = b[-200:]
print('total_hits', hits)
