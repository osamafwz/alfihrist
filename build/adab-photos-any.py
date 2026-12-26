import json,subprocess,urllib.parse,time,os,re,hashlib
ROOT='/downloads/alfihrist2'
UA='alfihrist-site-builder/1.0 (contact: osamafwz@gmail.com)'
A=json.load(open(ROOT+'/data/adab/authors.json',encoding='utf-8'))
missing=[(sec,a['name']) for sec in ('arabic','world') for a in A[sec] if not a.get('file')]
print('missing',len(missing),flush=True)

def api(host,params):
    url='https://%s/w/api.php?format=json&%s'%(host,params)
    for _ in range(3):
        r=subprocess.run(['curl','-s','--max-time','60','-A',UA,'-H','Accept: application/json',url],capture_output=True,text=True)
        try: return json.loads(r.stdout)
        except Exception: time.sleep(2)
    return {}

names=[n for _,n in missing]
found={}
for i in range(0,len(names),40):
    chunk=names[i:i+40]
    d=api('ar.wikipedia.org','action=query&redirects=1&prop=pageimages&piprop=name&pilicense=any&titles='+urllib.parse.quote('|'.join(chunk)))
    q=d.get('query') or {}
    norm={x['from']:x['to'] for x in q.get('normalized',[])}
    red={x['from']:x['to'] for x in q.get('redirects',[])}
    bytitle={v.get('title'):v for v in (q.get('pages') or {}).values()}
    for n in chunk:
        t=norm.get(n,n); t=red.get(t,t); v=bytitle.get(t)
        if v and v.get('pageimage'): found[n]=v['pageimage']
    if i%400==0: print('pageimages',i,len(found),flush=True)
    time.sleep(0.5)
print('ar pageimages',len(found),flush=True)

rest=[n for n in names if n not in found]
for i in range(0,len(rest),40):
    chunk=rest[i:i+40]
    d=api('en.wikipedia.org','action=query&redirects=1&prop=pageimages&piprop=name&pilicense=any&titles='+urllib.parse.quote('|'.join(chunk)))
    q=d.get('query') or {}
    bytitle={v.get('title'):v for v in (q.get('pages') or {}).values()}
    for n in chunk:
        v=bytitle.get(n)
        if v and v.get('pageimage'): found[n]=v['pageimage']
    time.sleep(0.5)
print('after en',len(found),flush=True)

# روابط الملفات + الرخصة من ar (الموسوعة العربية فيها الملفات غير الحرة)
files=list(found.items())
info={}
for i in range(0,len(files),40):
    chunk=files[i:i+40]
    d=api('ar.wikipedia.org','action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=520&titles='+urllib.parse.quote('|'.join('File:'+f for _,f in chunk)))
    bytitle={}
    for v in ((d.get('query') or {}).get('pages') or {}).values():
        t=v.get('title','')
        for pref in ('File:','ملف:'):
            if t.startswith(pref): t=t[len(pref):]
        bytitle[t.replace('_',' ')]=v
    for n,f in chunk:
        v=bytitle.get(f.replace('_',' '))
        if not v: continue
        ii=(v.get('imageinfo') or [{}])[0]
        em=ii.get('extmetadata') or {}
        info[n]={'thumb':ii.get('thumburl') or ii.get('url'),
                 'artist':re.sub(r'<[^>]+>','',(em.get('Artist') or {}).get('value','')).strip()[:200],
                 'license':(em.get('LicenseShortName') or {}).get('value','').strip(),
                 'file_title':f,
                 'commons':'https://ar.wikipedia.org/wiki/File:'+urllib.parse.quote(f.replace(' ','_'))}
    time.sleep(0.5)
print('info',len(info),flush=True)

TR={'ا':'a','أ':'a','إ':'e','آ':'aa','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'h','ء':'','ئ':'e','ؤ':'o'}
def slug(n):
    out=''.join(TR.get(c,'') for c in n if c not in 'ًٌٍَُِّْـ')
    out=re.sub(r'[^a-z]','',out.lower())
    return (out or 'auth')[:22]+'-'+hashlib.md5(n.encode()).hexdigest()[:6]
os.makedirs(ROOT+'/assets/adab',exist_ok=True)
photos={}
for n,v in info.items():
    if not v.get('thumb'): continue
    fn='assets/adab/'+slug(n)+'.jpg'
    p=os.path.join(ROOT,fn)
    ok=False
    for attempt in range(3):
        r=subprocess.run(['curl','-s','-L','--max-time','40','-A',UA,'-o',p,'-w','%{http_code} %{size_download}',v['thumb']],capture_output=True,text=True)
        code,size=(r.stdout.split()+['0','0'])[:2]
        if code.startswith('200') and int(size)>=3000:
            ok=True; break
        time.sleep(1.5)
    if not ok:
        try: os.remove(p)
        except: pass
        continue
    time.sleep(0.35)
    photos[n]={'file':fn,'bytes':int(size),'file_title':v['file_title'],'artist':v['artist'],'license':v['license'],'commons':v['commons']}
print('downloaded',len(photos),flush=True)

added=0
for sec,name in missing:
    p=photos.get(name)
    if not p: continue
    for a in A[sec]:
        if a['name']==name:
            a.update(p); added+=1
            break
json.dump(A,open(ROOT+'/data/adab/authors.json.tmp','w',encoding='utf-8'),ensure_ascii=False,indent=1)
os.replace(ROOT+'/data/adab/authors.json.tmp',ROOT+'/data/adab/authors.json')
tot=sum(1 for sec in ('arabic','world') for a in A[sec] if a.get('file'))
print('updated',added,'| now with photo',tot,'of',len(A['arabic'])+len(A['world']))
