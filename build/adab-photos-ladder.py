#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""سلم مصادر الصور: ويكي‑داتا → صفحة أي لغة → كومنز (depicts) → تحميل الأصل."""
import json, os, re, sys, time, hashlib, threading, subprocess, urllib.parse
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = 'alfihrist-site-builder/1.0 (contact: osamafwz@gmail.com)'
OUT = '/tmp/ladder_found.json'
lock = threading.Lock()

def api(url, tries=3):
    for i in range(tries):
        r = subprocess.run(['curl','-s','-L','--max-time','30','-A',UA,'-H','Accept: application/json',url],
                           capture_output=True, text=True)
        try:
            d = json.loads(r.stdout)
            if isinstance(d, dict) and d.get('error'):
                raise ValueError(str(d['error'])[:80])
            return d
        except Exception:
            time.sleep(1.0 + i)
    return {}

def batches(seq, n):
    seq = list(seq)
    for i in range(0, len(seq), n):
        yield seq[i:i+n]

TR={'ا':'a','أ':'a','إ':'e','آ':'aa','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'h','ء':'','ئ':'e','ؤ':'o'}
def slug(n):
    out=''.join(TR.get(c,'') for c in n if c not in 'ًٌٍَُِّْـ')
    out=re.sub(r'[^a-z]','',out.lower())
    return (out or 'auth')[:22]+'-'+hashlib.md5(n.encode()).hexdigest()[:6]

A = json.load(open(ROOT+'/data/adab/authors.json', encoding='utf-8'))
missing = []
for sec in ('arabic','world'):
    for a in A[sec]:
        if not a.get('file'):
            missing.append(a['name'])
print('missing', len(missing), flush=True)

# 1) اسم عربي → QID عبر ar.wikipedia
qid = {}
for b in batches(missing, 40):
    u = ('https://ar.wikipedia.org/w/api.php?action=query&format=json&prop=pageprops&ppprop=wikibase_item&redirects=1&titles='
         + urllib.parse.quote('|'.join(b)))
    d = api(u)
    for p in (d.get('query') or {}).get('pages', {}).values():
        q = (p.get('pageprops') or {}).get('wikibase_item')
        if q and p.get('title'):
            qid[p['title']] = q
print('arwiki pages with qid', len(qid), flush=True)

# مطابقة الأسماء: اسم الأديب → QID (بعد التطبيع)
def norm(s):
    s = re.sub(r'[ًٌٍَُِّْـ]', '', s)
    return s.replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ى','ي').replace('ة','ه').strip()
name2qid = {}
by_norm = {norm(t): q for t, q in qid.items()}
for n in missing:
    q = by_norm.get(norm(n))
    if q:
        name2qid[n] = q
print('names mapped to qid', len(name2qid), flush=True)

# 2) sitelinks
sitelinks = {}
qs = sorted(set(name2qid.values()))
for b in batches(qs, 50):
    u = ('https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&ids='
         + '|'.join(b))
    d = api(u)
    for k, ent in (d.get('entities') or {}).items():
        sl = {site: v.get('title') for site, v in (ent.get('sitelinks') or {}).items()
              if site.endswith('wiki') and not site.endswith('wiktionary')}
        if sl:
            sitelinks[k] = sl
print('entities with sitelinks', len(sitelinks), flush=True)

ORDER = ['enwiki','frwiki','dewiki','eswiki','itwiki','ruwiki','trwiki','fawiki','idwiki','ptwiki',
         'plwiki','nlwiki','svwiki','ukwiki','urwiki','hiwiki','zhwiki','hewiki','cswiki','rowiki',
         'dawiki','fiwiki','nowiki','elwiki','huwiki','bgwiki','srwiki','hrwiki','skwiki','cawiki']

def pageimage(wiki, title):
    u = ('https://%s.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=original%%7Cname&pilicense=any&redirects=1&titles=%s'
         % (wiki[:-4], urllib.parse.quote(title)))
    d = api(u)
    for p in (d.get('query') or {}).get('pages', {}).values():
        o = p.get('original') or {}
        if o.get('source'):
            return o['source'], p.get('pageimage') or '', o.get('width') or 0
    return None, '', 0

def commons_depict(q):
    u = ('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=5&srsearch=%s'
         % urllib.parse.quote('haswbstatement:P180=' + q))
    d = api(u)
    hits = [x['title'] for x in ((d.get('query') or {}).get('search') or [])]
    if not hits:
        return None
    u2 = ('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%%7Csize&iiurlwidth=520&titles=%s'
          % urllib.parse.quote('|'.join(hits[:5])))
    d2 = api(u2)
    for p in (d2.get('query') or {}).get('pages', {}).values():
        ii = (p.get('imageinfo') or [{}])[0]
        if ii.get('url') and (ii.get('width') or 0) >= 200 and (ii.get('height') or 0) >= 200:
            return ii['url'], p.get('title',''), ii.get('width') or 0
    return None

def download(name, url):
    fn = 'assets/adab/' + slug(name) + '.jpg'
    p = os.path.join(ROOT, fn)
    for i in range(3):
        r = subprocess.run(['curl','-s','-L','--max-time','45','-A',UA,'-o',p,'-w','%{http_code} %{size_download}'],capture_output=True,text=True)
        code, size = (r.stdout.split() + ['0','0'])[:2]
        if code.startswith('200') and int(size) >= 4000:
            return fn, int(size)
        time.sleep(1.2)
    try: os.remove(p)
    except Exception: pass
    return None, 0

found = {}
if os.path.exists(OUT):
    try: found = json.load(open(OUT, encoding='utf-8'))
    except Exception: found = {}

def work(name):
    if name in found:
        return
    q = name2qid.get(name)
    src = None
    if q and q in sitelinks:
        sl = sitelinks[q]
        for site in ORDER:
            t = sl.get(site)
            if not t:
                continue
            url, ftitle, w = pageimage(site, t)
            if url:
                src = {'url': url, 'file_title': ftitle, 'wiki': site, 'via': 'pageimage'}
                break
    if not src and q:
        r = commons_depict(q)
        if r:
            src = {'url': r[0], 'file_title': r[1], 'wiki': 'commons', 'via': 'depicts'}
    if not src:
        return
    fn, size = download(name, src['url'])
    if not fn:
        return
    with lock:
        found[name] = {'file': fn, 'bytes': size, 'file_title': src['file_title'],
                       'via': src['via'], 'wiki': src['wiki'],
                       'commons': ('https://commons.wikimedia.org/wiki/File:' + urllib.parse.quote(src['file_title'].replace(' ', '_'))) if src['wiki'] == 'commons' else ''}
        if len(found) % 25 == 0:
            json.dump(found, open(OUT + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False)
            os.replace(OUT + '.tmp', OUT)
            print('found', len(found), flush=True)

with ThreadPoolExecutor(max_workers=10) as ex:
    list(ex.map(work, missing))

json.dump(found, open(OUT + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False)
os.replace(OUT + '.tmp', OUT)
print('DONE found', len(found), 'of', len(missing), flush=True)

added = 0
for sec in ('arabic','world'):
    for a in A[sec]:
        f = found.get(a['name'])
        if f and not a.get('file'):
            a.update(f); added += 1
json.dump(A, open(ROOT+'/data/adab/authors.json.tmp','w',encoding='utf-8'), ensure_ascii=False, indent=1)
os.replace(ROOT+'/data/adab/authors.json.tmp', ROOT+'/data/adab/authors.json')
ar = sum(1 for a in A['arabic'] if a.get('file')); wo = sum(1 for a in A['world'] if a.get('file'))
print('updated', added, '| ar', ar, '/', len(A['arabic']), '| world', wo, '/', len(A['world']), '| total', ar+wo, '/', len(A['arabic'])+len(A['world']), flush=True)
