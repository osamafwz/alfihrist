import gzip, sys

path = sys.argv[1] if len(sys.argv) > 1 else 'data/theses.json.gz'
tot = 0
wf = 0
carry = b''
pat = b'"id":"'
with gzip.open(path, 'rb') as f:
    while True:
        c = f.read(1 << 23)
        if not c:
            break
        b = carry + c
        parts = b.split(pat)
        for p in parts[1:-1]:
            tot += 1
            if b'"download":"http' in p:
                wf += 1
        carry = parts[-1][:8000]
print('records', tot, 'with_download', wf, 'without', tot - wf)
