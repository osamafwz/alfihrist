#!/usr/bin/env python3
"""دمج سجلات توبقال (IMIST المغرب) في الماستر: تحويل المخطط + إزالة التكرار بالـurl + إلحاق بثّي."""
import sys, gzip, json, re, os, shutil, hashlib

SRC_FILES = ['/downloads/toubkal_new_1-41bd3861.json', '/downloads/toubkal_new_2-9ba976d3.json']
TARGET = 'data/master/theses.json.gz'

def existing_urls(path):
    urls=set()
    pat=re.compile(r'"url":"([^"]{1,300})"')
    with gzip.open(path,'rt',encoding='utf-8') as f:
        buf=''
        while True:
            c=f.read(1<<22)
            if not c: break
            buf+=c
            cut=buf.rfind('},{')
            if cut<0: continue
            urls.update(pat.findall(buf[:cut+1]))
            buf=buf[cut+2:]
        urls.update(pat.findall(buf))
    return urls

def clean(s):
    return re.sub(r'\s+',' ', (s or '').replace('\u200f','').replace('\u200e','')).strip(' ,;')

def conv(r):
    url=(r.get('record_url') or '').strip()
    if not url: return None
    y=r.get('year')
    year=int(y) if isinstance(y,str) and y.isdigit() and len(y)==4 else (int(y) if isinstance(y,int) and 1900<y<2100 else None)
    try: skb=int(float(r.get('size_mb') or 0)*1024)
    except Exception: skb=0
    sup=r.get('advisor') or []
    if isinstance(sup,str): sup=[sup] if sup.strip() else []
    subs=r.get('subjects') or []
    if isinstance(subs,str): subs=[subs] if subs.strip() else []
    return {
        'id':'toubkal-'+hashlib.sha1(url.encode()).hexdigest()[:16],
        'title':clean(r.get('title')),
        'title_en':clean(r.get('title_en')),
        'author':clean(r.get('author')),
        'supervisors':[clean(x) for x in sup if clean(x)],
        'abstract':(r.get('abstract') or '').strip(),
        'year':year,
        'degree':'phd',
        'language':(r.get('language') or '').strip(),
        'university':clean(r.get('publisher')),
        'country':'المغرب',
        'college':clean(r.get('dept')),
        'subjects':[clean(x) for x in subs if clean(x)],
        'url':url,
        'download':(r.get('pdf') or '').strip(),
        'format':'application/pdf',
        'size_kb':skb,
        'source':'toubkal',
        'topic':'',
    }

def main():
    have=existing_urls(TARGET)
    print('master urls:', len(have), flush=True)
    out=[]; dup=0; bad=0; ids=set()
    for p in (sys.argv[1:] or SRC_FILES):
        for r in json.load(open(p,encoding='utf-8')):
            c=conv(r)
            if not c: bad+=1; continue
            if c['url'] in have: dup+=1; continue
            if c['id'] in ids: dup+=1; continue
            have.add(c['url']); ids.add(c['id']); out.append(c)
    print('to add:', len(out), 'dup:', dup, 'invalid:', bad, flush=True)
    if not out: return
    blob=','.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in out)
    tmp=TARGET+'.tmp'
    with gzip.open(TARGET,'rt',encoding='utf-8') as f, gzip.open(tmp,'wt',encoding='utf-8',compresslevel=6) as w:
        carry=''
        while True:
            chunk=f.read(1<<22)
            if not chunk: break
            b=carry+chunk
            if len(b)<=8: carry=b; continue
            w.write(b[:-8]); carry=b[-8:]
        assert carry.endswith(']}'), repr(carry)
        w.write(carry[:-2]+','+blob+']}')
    shutil.move(tmp,TARGET)
    print('appended', len(out))

if __name__=='__main__':
    main()
