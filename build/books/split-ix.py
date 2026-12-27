import gzip,json,os,sys
IX='data/books/ix'
LIMIT=220*1024
def shard_file(key):
    return '_'.join(format(ord(c),'x') for c in key)
mf=json.load(open(os.path.join(IX,'manifest.json'),encoding='utf-8'))
print('before: files',mf.get('files'),'split',mf.get('split'))
split=[]
files=0
big=[]
for n in sorted(os.listdir(IX)):
    if not n.endswith('.json.gz') or n.startswith('manifest'):
        continue
    key=''.join(chr(int(x,16)) for x in n[:-8].split('_'))
    if len(key)!=2:
        files+=1
        continue
    p=os.path.join(IX,n)
    with gzip.open(p) as fh:
        obj=json.load(fh)
    raw=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode()
    if len(raw)<=LIMIT:
        files+=1
        continue
    groups={}
    for tok,post in obj.items():
        groups.setdefault(tok[:3],{})[tok]=post
    for k3,b3 in groups.items():
        with gzip.open(os.path.join(IX,shard_file(k3)+'.json.gz'),'wt',encoding='utf-8') as fh:
            json.dump(b3,fh,ensure_ascii=False,separators=(',',':'))
        files+=1
    os.remove(p)
    split.append([key,3])
    big.append((key,len(raw)))
print('split buckets',len(split),big[:8])
mf['files']=files
mf['split']=sorted(split,key=lambda x:-len(x[0]))
mf['updated']=__import__('datetime').date.today().isoformat()
json.dump(mf,open(os.path.join(IX,'manifest.json'),'w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
with gzip.open(os.path.join(IX,'manifest.json.gz'),'wt',encoding='utf-8') as fh:
    json.dump(mf,fh,ensure_ascii=False,separators=(',',':'))
print('after: files',files,'split',mf['split'][:5])
