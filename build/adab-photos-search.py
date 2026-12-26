#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""خطوة ٢: بحث ويكي‑داتا بالاسم العربي → QID → تأكيد إنه إنسان → صورة من أي ويكي أو كومنز."""
import json, os, re, signal, sys, time, hashlib, threading, subprocess, urllib.parse
from concurrent.futures import ThreadPoolExecutor
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA='alfihrist-site-builder/1.0 (contact: osamafwz@gmail.com)'
OUT='/tmp/search_found.json'
lock=threading.Lock()

def api(url,tries=3):
    for i in range(tries):
        r=subprocess.run(['curl','-s','-L','--max-time','30','-A',UA,'-H','Accept: application/json',url],capture_output=True,text=True)
        try:
            d=json.loads(r.stdout)
            if isinstance(d,dict) and d.get('error'): raise ValueError('err')
            return d
        except Exception: time.sleep(0.8+i)
    return {}

TR={'ا':'a','أ':'a','إ':'e','آ':'aa','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'h','ء':'','ئ':'e','ؤ':'o'}
def slug(n):
    out=''.join(TR.get(c,'') for c in n if c not in 'ًٌٍَُِّْـ')
    out=re.sub(r'[^a-z]','',out.lower())
    return (out or 'auth')[:22]+'-'+hashlib.md5(n.encode()).hexdigest()[:6]

A=json.load(open(ROOT+'/data/adab/authors.json',encoding='utf-8'))
missing=[a['name'] for sec in ('arabic','world') for a in A[sec] if not a.get('file')]
print('missing',len(missing),flush=True)

def search_qid(name):
    u=('https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=ar&uselang=ar&limit=3&search='
       + urllib.parse.quote(name))
    d=api(u)
    for r in (d.get('search') or []):
        q=r.get('id'); desc=(r.get('description') or '')
        if not q: continue
        return q, desc
    return None,''

def is_human(q):
    u='https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids='+q
    d=api(u)
    ent=(d.get('entities') or {}).get(q) or {}
    cl=((ent.get('claims') or {}).get('P31') or [])
    for c in cl:
        v=(((c.get('mainsnak') or {}).get('datavalue') or {}).get('value') or {})
        if v.get('id')=='Q5': return True
    return False

def pageimage(wiki,title):
    u=('https://%s.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=original&pilicense=any&redirects=1&titles=%s'
       %(wiki[:-4],urllib.parse.quote(title)))
    d=api(u)
    for p in (d.get('query') or {}).get('pages',{}).values():
        o=p.get('original') or {}
        if o.get('source'): return o['source'],p.get('pageimage') or ''
    return None,''

ORDER=['enwiki','frwiki','dewiki','eswiki','itwiki','ruwiki','trwiki','fawiki','idwiki','ptwiki','plwiki','nlwiki','svwiki','ukwiki','urwiki','hiwiki','zhwiki','hewiki','cswiki','rowiki']

def commons_depict(q):
    u='https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=5&srsearch='+urllib.parse.quote('haswbstatement:P180='+q)
    d=api(u)
    hits=[x['title'] for x in ((d.get('query') or {}).get('search') or [])]
    if not hits: return None
    u2=('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%%7Csize&titles=%s'
        %urllib.parse.quote('|'.join(hits[:5])))
    d2=api(u2)
    for p in (d2.get('query') or {}).get('pages',{}).values():
        ii=(p.get('imageinfo') or [{}])[0]
        if ii.get('url') and (ii.get('width') or 0)>=200 and (ii.get('height') or 0)>=200:
            return ii['url'],p.get('title','')
    return None

def download(name,url):
    fn='assets/adab/'+slug(name)+'.jpg'; p=os.path.join(ROOT,fn)
    for i in range(3):
        r=subprocess.run(['curl','-s','-L','--max-time','45','-A',UA,'-o',p,'-w','%{http_code} %{size_download}'],capture_output=True,text=True)
        code,size=(r.stdout.split()+['0','0'])[:2]
        if code.startswith('200') and int(size)>=4000: return fn,int(size)
        time.sleep(1.2)
    try: os.remove(p)
    except Exception: pass
    return None,0

found={}
if os.path.exists(OUT):
    try: found=json.load(open(OUT,encoding='utf-8'))
    except Exception: found={}

def work(name):
    if name in found: return
    q,desc=search_qid(name)
    if not q: return
    u='https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims%7Csitelinks&ids='+q
    d=api(u); ent=(d.get('entities') or {}).get(q) or {}
    human=False
    for c in ((ent.get('claims') or {}).get('P31') or []):
        v=(((c.get('mainsnak') or {}).get('datavalue') or {}).get('value') or {})
        if v.get('id')=='Q5': human=True; break
    if not human: return
    sl={s:v.get('title') for s,v in (ent.get('sitelinks') or {}).items() if s.endswith('wiki')}
    src=None
    for site in ORDER:
        t=sl.get(site)
        if not t: continue
        url,ft=pageimage(site,t)
        if url: src={'url':url,'file_title':ft,'wiki':site,'via':'search+pageimage','qid':q}; break
    if not src:
        r=commons_depict(q)
        if r: src={'url':r[0],'file_title':r[1],'wiki':'commons','via':'search+depicts','qid':q}
    if not src: return
    fn,size=download(name,src['url'])
    if not fn: return
    with lock:
        found[name]={'file':fn,'bytes':size,'file_title':src['file_title'],'via':src['via'],'wiki':src['wiki'],'qid':src['qid'],
                     'commons':('https://commons.wikimedia.org/wiki/File:'+urllib.parse.quote(src['file_title'].replace(' ','_'))) if src['wiki']=='commons' else ''}
        if len(found)%25==0:
            json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
            print('found',len(found),flush=True)

LIM=int(os.environ.get('LIMIT','0') or 0)
todo=[n for n in missing if n not in found]
if LIM: todo=todo[:LIM]
def dump(*a):
    json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
    print('SAVED',len(found),flush=True); sys.exit(0)
signal.signal(signal.SIGTERM, dump)
print('todo',len(todo),flush=True)
try:
    with ThreadPoolExecutor(max_workers=12) as ex:
        list(ex.map(work,todo))
except Exception as e:
    print('ERR',repr(e)[:200],flush=True)
json.dump(found,open(OUT+'.tmp','w',encoding='utf-8'),ensure_ascii=False); os.replace(OUT+'.tmp',OUT)
print('DONE found',len(found),'of',len(missing),flush=True)
added=0
for sec in ('arabic','world'):
    for a in A[sec]:
        f=found.get(a['name'])
        if f and not a.get('file'): a.update(f); added+=1
json.dump(A,open(ROOT+'/data/adab/authors.json.tmp','w',encoding='utf-8'),ensure_ascii=False,indent=1)
os.replace(ROOT+'/data/adab/authors.json.tmp',ROOT+'/data/adab/authors.json')
ar=sum(1 for a in A['arabic'] if a.get('file')); wo=sum(1 for a in A['world'] if a.get('file'))
print('updated',added,'| ar',ar,'/',len(A['arabic']),'| world',wo,'/',len(A['world']),'| total',ar+wo,'/',len(A['arabic'])+len(A['world']),flush=True)
