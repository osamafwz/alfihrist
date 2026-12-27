import gzip,json,os,collections,hashlib
ROOT='/downloads/alfihrist2'
src=os.path.join(ROOT,'data','books','idmap.json.gz')
out=os.path.join(ROOT,'data','books','idmap')
os.makedirs(out,exist_ok=True)
for f in os.listdir(out):
    os.remove(os.path.join(out,f))
d=json.loads(gzip.open(src,'rb').read())
print('idmap',len(d))
buckets=collections.defaultdict(dict)
for k,v in d.items():
    b=hashlib.md5(k.encode('utf-8')).hexdigest()[:2]
    buckets[b][k]=v
for name,b in buckets.items():
    raw=json.dumps(b,ensure_ascii=False,separators=(',',':'))
    # الواجهة بتطلب .json — فبنكتب الاثنين (الـgz للتوافق القديم)
    with open(os.path.join(out,name+'.json'),'w',encoding='utf-8') as fh:
        fh.write(raw)
    with gzip.open(os.path.join(out,name+'.json.gz'),'wt',encoding='utf-8') as fh:
        fh.write(raw)
print('buckets',len(buckets),'max entries',max(len(b) for b in buckets.values()),'min',min(len(b) for b in buckets.values()))
