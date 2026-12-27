import sys, json, random, urllib.request, concurrent.futures as cf
sys.path.insert(0,'/tmp')
from dedupe6 import iter_records
src = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv)>2 else 30
recs = [json.loads(t) for t in iter_records('/downloads/alfihrist/data/theses.json.gz') if ('"source":"%s"' % src) in t]
print(src, 'in data', len(recs))
smp = random.sample(recs, min(n, len(recs)))
def chk(r):
    req = urllib.request.Request(r['download'], headers={'Range':'bytes=0-1023','User-Agent':'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(req, timeout=30) as f:
            ct = f.headers.get('Content-Type',''); head = f.read(1024)
        return ('pdf' in ct.lower()) and head[:5]==b'%PDF-', ct
    except Exception as e:
        return False, 'ERR '+str(e)[:40]
with cf.ThreadPoolExecutor(6) as ex:
    res = list(ex.map(chk, smp))
print(src, 'sample', len(res), 'ok', sum(1 for x in res if x[0]), '|', sorted({x[1] for x in res}))
