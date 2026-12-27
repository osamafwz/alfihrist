import gzip, re, sys

needle = sys.argv[1].encode()
path = sys.argv[2] if len(sys.argv) > 2 else '/downloads/alfihrist/data/master/theses.json.gz'
maxshow = int(sys.argv[3]) if len(sys.argv) > 3 else 3
idpat = re.compile(rb'"id":"([^"]{1,80})"')
count = 0
shown = 0
carry = b''
with gzip.open(path, 'rb') as f:
    while True:
        c = f.read(1 << 22)
        if not c:
            break
        b = carry + c
        start = 0
        while True:
            i = b.find(needle, start)
            if i < 0:
                break
            count += 1
            if shown < maxshow:
                ids = idpat.findall(b[max(0, i - 3000):i])
                rid = ids[-1].decode('utf-8', 'ignore') if ids else '?'
                print('HIT', rid, '|', b[i:i + 120].decode('utf-8', 'ignore'))
                shown += 1
            start = i + 1
        carry = b[-4000:]
print('total_hits', count)
