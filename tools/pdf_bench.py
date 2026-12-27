import gzip, json, glob, subprocess, time, os, tempfile, statistics

BASE = '/downloads/alfihrist'
fs = sorted(glob.glob(BASE + '/data/isced/*.json.gz'), key=os.path.getsize, reverse=True)[:3]
urls = []
for f in fs:
    with gzip.open(f, 'rt', encoding='utf-8') as fh:
        d = json.load(fh)
    for row in d:
        if len(row) >= 8 and isinstance(row[7], str) and row[7].startswith('http'):
            urls.append(row[7])
        if len(urls) >= 40:
            break
    if len(urls) >= 40:
        break

urls = urls[:20]
print('sample urls', len(urls))
ok = 0
times = []
sizes = []
texts = []
for u in urls:
    tmp = tempfile.mktemp(suffix='.pdf')
    t0 = time.time()
    r = subprocess.run(['curl', '-s', '-L', '--max-time', '40', '-A', 'Mozilla/5.0', '-o', tmp, u],
                       capture_output=True)
    dt = time.time() - t0
    if not os.path.exists(tmp) or os.path.getsize(tmp) < 2000:
        continue
    with open(tmp, 'rb') as fh:
        head = fh.read(5)
    if head[:4] != b'%PDF':
        os.unlink(tmp)
        continue
    sizes.append(os.path.getsize(tmp))
    t1 = time.time()
    p = subprocess.run(['pdftotext', '-q', tmp, '-'], capture_output=True, timeout=60)
    dt2 = time.time() - t1
    txt = p.stdout.decode('utf-8', 'ignore')
    texts.append(len(txt))
    ok += 1
    times.append((round(dt, 2), round(dt2, 2)))
    os.unlink(tmp)

print('downloaded+extracted', ok, 'of', len(urls))
if times:
    print('download s: mean %.2f max %.2f' % (statistics.mean(t[0] for t in times), max(t[0] for t in times)))
    print('pdftotext s: mean %.2f max %.2f' % (statistics.mean(t[1] for t in times), max(t[1] for t in times)))
    print('pdf MB: mean %.2f max %.2f' % (statistics.mean(sizes) / 1e6, max(sizes) / 1e6))
    print('text KB: mean %.1f max %.1f' % (statistics.mean(texts) / 1e3, max(texts) / 1e3))
    tot = sum(t[0] + t[1] for t in times)
    print('total seconds for %d: %.1f -> %.2f s/record' % (ok, tot, tot / ok))
