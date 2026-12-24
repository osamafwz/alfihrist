import gzip,json,os,hashlib,collections,sys
ROOT='/downloads/alfihrist2'
BK=os.path.join(ROOT,'data','books')
META=os.path.join(BK,'meta')
MASTER=os.path.join(ROOT,'data','master','books','books.jsonl.gz')

shards={}
for n in sorted(os.listdir(META)):
    if not n.endswith('.json.gz'): continue
    key=n[:-8]
    with gzip.open(os.path.join(META,n),'rt',encoding='utf-8') as fh:
        shards[key]=json.load(fh)
print('shards',len(shards),'rows',sum(len(v) for v in shards.values()))

idmap=json.loads(gzip.open(os.path.join(BK,'idmap.json.gz'),'rb').read())
print('idmap',len(idmap))

added=0; skipped=0
newrows=[]
with gzip.open(MASTER,'rt',encoding='utf-8') as fh:
    for line in fh:
        line=line.strip()
        if not line: continue
        r=json.loads(line)
        if r[0] in idmap:
            continue
        if not (r[10] or r[11]):
            skipped+=1; continue
        b=hashlib.md5(r[0].encode('utf-8')).hexdigest()[:2]
        arr=shards.get(b)
        if arr is None:
            arr=[]; shards[b]=arr
        arr.append(r)
        idmap[r[0]]='%s:%d'%(b,len(arr)-1)
        added+=1
        newrows.append(r)
print('added',added,'skipped(no pdf)',skipped)

for k,arr in shards.items():
    p=os.path.join(META,k+'.json.gz')
    with gzip.open(p+'.tmp','wt',encoding='utf-8') as fh:
        json.dump(arr,fh,ensure_ascii=False,separators=(',',':'))
    os.replace(p+'.tmp',p)
print('meta written, total rows',sum(len(v) for v in shards.values()))

with gzip.open(os.path.join(BK,'idmap.json.gz'),'wt',encoding='utf-8') as fh:
    json.dump(idmap,fh,ensure_ascii=False,separators=(',',':'))
print('idmap written',len(idmap))

# buckets
out=os.path.join(BK,'idmap')
os.makedirs(out,exist_ok=True)
for f in os.listdir(out): os.remove(os.path.join(out,f))
buckets=collections.defaultdict(dict)
for k,v in idmap.items():
    buckets[hashlib.md5(k.encode('utf-8')).hexdigest()[:2]][k]=v
for name,b in buckets.items():
    with gzip.open(os.path.join(out,name+'.json.gz'),'wt',encoding='utf-8') as fh:
        json.dump(b,fh,ensure_ascii=False,separators=(',',':'))
print('idmap buckets',len(buckets))

# manifest
mp=os.path.join(BK,'manifest.json')
mf=json.load(open(mp,encoding='utf-8'))
mf['count']=len(idmap)
mf['withPdf']=len(idmap)
import datetime
mf['updated']=datetime.date.today().isoformat()
json.dump(mf,open(mp,'w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
with gzip.open(mp+'.gz','wt',encoding='utf-8') as fh:
    json.dump(mf,fh,ensure_ascii=False,separators=(',',':'))
print('manifest count',mf['count'])
