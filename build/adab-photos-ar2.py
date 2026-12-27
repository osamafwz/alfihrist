#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""خطوة ٢ب: بحث في ويكيبيديا العربي بالاسم → صفحة → صورة → ويكي‑داتا → لغات أخرى → كومنز."""
import json, os, re, signal, sys, time, hashlib, threading, subprocess, urllib.parse
from concurrent.futures import ThreadPoolExecutor
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA='alfihrist-site-builder/1.0 (contact: osamafwz@gmail.com)'
OUT='/tmp/ar2_found.json'
lock=threading.Lock()

def api(url,tries=2):
    for i in range(tries):
        r=subprocess.run(['curl','-s','-L','--max-time','20','-A',UA,url],capture_output=True,text=True)
        try:
            d=json.loads(r.stdout)
            if isinstance(d,dict): return d
        except Exception: pass
        time.sleep(0.5)
    return {}

TR={'ا':'a','أ':'a','إ':'e','آ':'aa','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'h','ء':'','ئ':'e','ؤ':'o'}
def slug(n):
    out=''.join(TR.get(c,'') for c in n if c not in 'ًٌٍَُِّْـ')
    out=re.sub(r'[^a-z]','',out.lower())
    return (out or 'auth')[:22]+'-'+hashlib.md5(n.encode()).hexdigest()[:6]

A=json.load(open(ROOT+'/data/adab/authors.json',encoding='utf-8'))
missing=[a['name'] for sec in ('arabic','world') for a in A[sec] if not a.get('file')]

def ar_search(name):
    u=('https://ar.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=3&srsearch='
       + urllib.parse.quote(name))
    d=api(u)
    for x in ((d.get('query') or {}).get('search') or []):
        if x.get('title'): return x['title']
    return None

def pageimage(site,title):
    u=('https://%s.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=original&pilicense=any&redirects=1&titles=%s'
       %(site[:-4],urllib.parse.quote(title)))
    d=api(u)
    for p in (d.get('query') or {}).get('pages',{}).values():
        o=p.get('original') or {}
        if o.get('source'): return o['source']
    return None

def qid_of(title):
    u=('https://ar.wikipedia.org/w/api.php?action=query&format=json&prop=pageprops&ppprop=wikibase_item&redirects=1&titles='
       + urllib.parse.quote(title))
    d=api(u)
    for p in (d.get('query') or {}).get('pages',{}).values():
        q=(p.get('pageprops') or {}).get('wikibase_item')
        if q: return q
    return None

ORDER=['enwiki','frwiki','dewiki','eswiki','arwiki','fawiki','trwiki','itwiki','ruwiki','urwiki','idwiki','ptwiki','hewiki','plwiki','nlwiki']

def commons_depict(q):
    u=('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=5&srsearch='
       + urllib.parse.quote('haswbstatement:P180='+q))
    d=api(u)
    hits=[x['title'] for x in ((d.get('query') or {}).get('search') or [])]
    if not hits: return None
    u2=('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size&titles='
        + urllib.parse.quote('|'.join(hits[:5])))
    d2=api(u2)
    for p in (d2.get('query') or {}).get('pages',{}).values():
        ii=(p.get('imageinfo') or [{}])[0]
        if ii.get('url') and (ii.get('width') or 0)>=200 and (ii.get('height') or 0)>=200:
            return ii['url'],p.get('title','')
    return None

def download(name,url):
    fn='assets/adab/'+slug(name)+'.jpg'; p=os.path.join(ROOT,fn)
    for i in range(2):
        r=subprocess.run(['curl','-s','-L','--max-time','40','-A',UA,'-o',p,'-w','%{http_code} %{size_download}'],capture_output=True,text=True)
        code,size=(r.stdout.split()+['0','0'])[:2]
        if code.startswith('200') and int(size)>=4000: return fn,int(size)
        time.sleep(1)
    try: os.remove(p)
    except Exception: pass
    return None,0

found={}
if os.path.exists(OUT):
    try: found=json.load(open(OUT,encoding='utf-8'))
    except Exception: found={}

def work(name):
    if name in found: return
    t=ar_search(name)
    if not t: return
    url=pageimage('arwiki',t); via='ar-search'; wiki='arwiki'
    if not url:
        q=qid_of(t)
        if q:
            d=api('https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&ids='+q)
            ent=(d.get('entities') or {}).get(q,{})
            sl={s:v.get('title') for s,v in (ent.get('sitelinks') or {}).items() if s.endswith('wiki')}
            for site in ORDER:
                tt=sl.get(site)
                if not tt: continue
                u2=pageimage(site,tt)
                if u2: url=u2; wiki=site; via='ar-search+sitelink'; break
            if not url:
                r=commons_depict(q)
                if r: url=r[0]; wiki='commons'; via='depicts'
    if not url: return
    fn,size=download(name,url)
    if not fn: return
    with lock:
        found[name]={'file':fn,'bytes':size,'file_title':'','via':via,'wiki':wiki,'commons':''}
        if len(found)%20==0:
            json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
            print('found',len(found),flush=True)

LIM=int(os.environ.get('LIMIT','0') or 0)
todo=[n for n in missing if n not in found]
if LIM: todo=todo[:LIM]
def dump(*a):
    json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
    print('SAVED',len(found),flush=True); sys.exit(0)
signal.signal(signal.SIGTERM,dump)
print('todo',len(todo),flush=True)
with ThreadPoolExecutor(max_workers=12) as ex:
    list(ex.map(work,todo))
json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
print('DONE',len(found),flush=True)
added=0
for sec in ('arabic','world'):
    for a in A[sec]:
        f=found.get(a['name'])
        if f and not a.get('file'): a.update(f); added+=1
json.dump(A,open(ROOT+'/data/adab/authors.json.tmp','w',encoding='utf-8'),ensure_ascii=False,indent=1)
os.replace(ROOT+'/data/adab/authors.json.tmp',ROOT+'/data/adab/authors.json')
ar=sum(1 for a in A['arabic'] if a.get('file')); wo=sum(1 for a in A['world'] if a.get('file'))
print('updated',added,'| ar',ar,'| world',wo,'| total',ar+wo,'/',len(A['arabic'])+len(A['world']),flush=True)
