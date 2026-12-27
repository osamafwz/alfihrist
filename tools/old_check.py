import sys, json, time, os, urllib.request, urllib.error
sys.path.insert(0,'/tmp')
from reader import iter_records
OUT='/tmp/old_links.jsonl'
done=set()
if os.path.exists(OUT):
    for line in open(OUT):
        try: done.add(json.loads(line)['id'])
        except Exception: pass
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'
f=open(OUT,'a')
n=0
for t in iter_records('/downloads/alfihrist/data/theses.json.gz'):
    r=json.loads(t)
    if r.get('source')!='old': continue
    if r['id'] in done: continue
    u=(r.get('download') or '').strip(); page=(r.get('url') or '').strip()
    status=0; kind='dead'
    if u.startswith('http'):
        try:
            req=urllib.request.Request(u, headers={'Range':'bytes=0-1023','User-Agent':UA,'Referer':page or u})
            with urllib.request.urlopen(req, timeout=20) as resp:
                ct=resp.headers.get('Content-Type',''); head=resp.read(64)
                status=resp.status
                kind='live' if ('pdf' in ct.lower() or head[:4]==b'%PDF') else 'dead'
        except urllib.error.HTTPError as e:
            status=e.code; kind='blocked' if e.code in (403,429) else 'dead'
        except Exception:
            status=0; kind='dead'
    else:
        kind='dead'
    f.write(json.dumps({'id':r['id'],'status':status,'kind':kind,'url':u[:200]}, ensure_ascii=False)+'\n'); f.flush()
    n+=1
    time.sleep(1.0)
print('checked', n)
