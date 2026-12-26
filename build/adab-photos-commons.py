#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""خطوة ٣: كومنز بالتحقق — تصنيفات بالاسم + globalusage على صفحة مطابقة."""
import json, os, re, signal, sys, time, hashlib, threading, subprocess, urllib.parse
from concurrent.futures import ThreadPoolExecutor
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA='alfihrist-site-builder/1.0 (contact: osamafwz@gmail.com)'
OUT='/tmp/commons_found.json'
META='/tmp/commons_meta.json'
lock=threading.Lock()

def api(url,tries=2):
    for i in range(tries):
        r=subprocess.run(['curl','-s','-L','--max-time','20','-A',UA,url],capture_output=True,text=True)
        try:
            d=json.loads(r.stdout)
            if isinstance(d,dict): return d
        except Exception: pass
        time.sleep(0.4)
    return {}

TR={'ا':'a','أ':'a','إ':'e','آ':'aa','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'h','ء':'','ئ':'e','ؤ':'o'}
def slug(n):
    out=''.join(TR.get(c,'') for c in n if c not in 'ًٌٍَُِّْـ')
    out=re.sub(r'[^a-z]','',out.lower())
    return (out or 'auth')[:22]+'-'+hashlib.md5(n.encode()).hexdigest()[:6]

def norm(s):
    s=re.sub(r'\s*\([^)]*\)\s*',' ',s or '')
    s=re.sub(r'[ًٌٍَُِّْـ]','',s)
    s=s.replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ى','ي').replace('ة','ه')
    s=re.sub(r'^(ال|أل)','',s.strip())
    return re.sub(r'\s+',' ',s).strip().lower()

A=json.load(open(ROOT+'/data/adab/authors.json',encoding='utf-8'))
missing=[a['name'] for sec in ('arabic','world') for a in A[sec] if not a.get('file')]
print('missing',len(missing),flush=True)

def batches(seq,n):
    seq=list(seq)
    for i in range(0,len(seq),n): yield seq[i:i+n]

# خريطة: اسم → (عنوان ويكيبيديا العربي، عنوان إنجليزي، qid)
meta={}
for b in batches(missing,40):
    u=('https://ar.wikipedia.org/w/api.php?action=query&format=json&prop=pageprops%7Clanglinks&ppprop=wikibase_item&lllang=en&redirects=1&titles='
       + urllib.parse.quote('|'.join(b)))
    d=api(u)
    for p in (d.get('query') or {}).get('pages',{}).values():
        if not p.get('title'): continue
        q=(p.get('pageprops') or {}).get('wikibase_item') or ''
        ll=(p.get('langlinks') or [{}])
        en=ll[0].get('*') if ll and isinstance(ll[0],dict) else ''
        meta[p['title']]={'ar':p['title'],'en':en,'qid':q}
by_norm={norm(t):v for t,v in meta.items()}
for n in missing:
    v=by_norm.get(norm(n))
    if v: meta.setdefault(n,v)
print('meta for',sum(1 for n in missing if n in meta),flush=True)

BAD=re.compile(r'logo|map\b|signature|stamp|icon|\.svg|\.pdf|\.djvu|cover|poster|banknote|coin|flag|seal|chart|diagram',re.I)

def en_label(name,qid):
    if qid:
        d=api('https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=en&ids='+qid)
        e=(d.get('entities') or {}).get(qid) or {}
        v=((e.get('labels') or {}).get('en') or {}).get('value')
        if v: return v
    d=api('https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=ar&uselang=en&limit=1&search='+urllib.parse.quote(name))
    for r in (d.get('search') or []):
        q=r.get('id')
        if q:
            d2=api('https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=en&ids='+q)
            e=(d2.get('entities') or {}).get(q) or {}
            v=((e.get('labels') or {}).get('en') or {}).get('value')
            if v: return v
    return ''

def commons_cats(q):
    out=[]
    for term in q:
        if not term: continue
        u=('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=14&srlimit=4&srsearch='
           + urllib.parse.quote(term))
        d=api(u)
        for x in ((d.get('query') or {}).get('search') or []):
            t=x['title']
            if t.lower().startswith('category:'): out.append(t)
    return out

def cat_files(cat):
    u=('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=file&cmlimit=50&cmtitle='
       + urllib.parse.quote(cat))
    d=api(u)
    return [x['title'] for x in ((d.get('query') or {}).get('categorymembers') or [])]

def file_info(files):
    u=('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo%7Cglobalusage&gulimit=30&iiprop=url%7Csize&titles='
       + urllib.parse.quote('|'.join(files[:20])))
    d=api(u)
    res={}
    for p in (d.get('query') or {}).get('pages',{}).values():
        ii=(p.get('imageinfo') or [{}])[0]
        gu=p.get('globalusage') or []
        res[p.get('title','')]={'url':ii.get('url') or '','w':ii.get('width') or 0,'h':ii.get('height') or 0,
                                'usage':[(g.get('wiki',''),g.get('title','')) for g in gu]}
    return res

def download(name,url):
    fn='assets/adab/'+slug(name)+'.jpg'; p=os.path.join(ROOT,fn)
    for i in range(2):
        r=subprocess.run(['curl','-s','-L','--max-time','40','-A',UA,'-o',p,'-w','%{http_code} %{size_download}'],capture_output=True,text=True)
        code,size=(r.stdout.split()+['0','0'])[:2]
        if code.startswith('200') and int(size)>=5000: return fn,int(size)
        time.sleep(1)
    try: os.remove(p)
    except Exception: pass
    return None,0

found={}; log={}
if os.path.exists(OUT):
    try: found=json.load(open(OUT,encoding='utf-8'))
    except Exception: found={}
if os.path.exists(META):
    try: log=json.load(open(META,encoding='utf-8'))
    except Exception: log={}

def work(name):
    if name in found: return
    m=meta.get(name) or {}
    names={norm(name)}
    if m.get('ar'): names.add(norm(m['ar']))
    en=m.get('en') or en_label(name, m.get('qid',''))
    if en: names.add(norm(en))
    names={x for x in names if x and len(x)>3}
    cats=commons_cats([name, m.get('en','')])
    cands=[]
    for c in cats:
        if any(n and n in norm(c) for n in names if len(n)>3):
            cands.extend(cat_files(c))
    cands=[c for c in dict.fromkeys(cands) if not BAD.search(c)]
    if not cands:
        with lock: log[name]={'stage':'no_category'}
        return
    info=file_info(cands)
    pick=None
    for t,v in info.items():
        if not v['url'] or v['w']<200 or v['h']<200: continue
        ok=False
        for _,ut in v['usage']:
            nu=norm(ut.replace('_',' '))
            if any(re.search(r'(^|\s)'+re.escape(n)+r'(\s|$)',nu) for n in names):
                ok=True; break
        if ok:
            pick=(t,v,'globalusage'); break
    if not pick:
        with lock: log[name]={'stage':'unverified','cats':cats[:3],'files':list(info)[:3]}
        return
    fn,size=download(name,pick[1]['url'])
    if not fn: return
    with lock:
        found[name]={'file':fn,'bytes':size,'file_title':pick[0],'via':'commons-category','wiki':'commons',
                     'commons':'https://commons.wikimedia.org/wiki/'+urllib.parse.quote(pick[0].replace(' ','_'))}
        log[name]={'stage':'ok','via':pick[2],'file':pick[0]}
        if len(found)%10==0:
            json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
            json.dump(log,open(META+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(META+'.tmp',META)
            print('found',len(found),flush=True)

LIM=int(os.environ.get('LIMIT','0') or 0)
todo=[n for n in missing if n not in found]
if LIM: todo=todo[:LIM]
def dump(*a):
    json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
    json.dump(log,open(META+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(META+'.tmp',META)
    print('SAVED',len(found),flush=True); sys.exit(0)
signal.signal(signal.SIGTERM,dump)
print('todo',len(todo),flush=True)
with ThreadPoolExecutor(max_workers=10) as ex:
    list(ex.map(work,todo))
json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
json.dump(log,open(META+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(META+'.tmp',META)
from collections import Counter
print('DONE',len(found),Counter(v.get('stage') for v in log.values()),flush=True)
