#!/usr/bin/env python3
"""دمج دفعات تيارت (dspace.univ-tiaret.dz) في الماستر: تحويل المخطط + منع التكرار + إلحاق بثّي."""
import sys, gzip, json, re, shutil

TARGET='data/master/theses.json.gz'
def existing_urls(path):
    urls=set(); pat=re.compile(r'"url":"([^"]{1,300})"')
    with gzip.open(path,'rt',encoding='utf-8') as f:
        buf=''
        while True:
            c=f.read(1<<22)
            if not c: break
            buf+=c
            cut=buf.rfind('},{')
            if cut<0: continue
            urls.update(pat.findall(buf[:cut+1])); buf=buf[cut+2:]
        urls.update(pat.findall(buf))
    return urls

def clean(s): return re.sub(r'\s+',' ',(s or '')).strip()

def conv(r):
    url=(r.get('record_url') or '').strip()
    if not url: return None
    slug=url.rstrip('/').split('/')[-1]
    y=r.get('year'); year=int(y) if isinstance(y,str) and y.isdigit() and len(y)==4 else None
    lang=clean(r.get('language'))
    if lang in ('other',''): lang=''
    subj=r.get('subject') or ''
    return {
        'id':'tiaret-ems-'+slug,
        'title':clean(r.get('title')), 'title_en':'',
        'author':clean(r.get('author')), 'supervisors':[],
        'abstract':(r.get('abstract') or '').strip(),
        'year':year, 'degree':'', 'language':lang,
        'university':clean(r.get('university')), 'country':clean(r.get('country')) or 'الجزائر',
        'college':clean(r.get('college') or r.get('department') or ''),
        'subjects':[clean(subj)] if clean(subj) else [],
        'url':url, 'download':(r.get('pdf') or '').strip(),
        'format':'application/pdf', 'size_kb':0, 'source':'tiaret', 'topic':'',
    }

def main(path):
    have=existing_urls(TARGET); print('master urls:',len(have),flush=True)
    out=[]; dup=0; bad=0; ids=set()
    for r in json.load(open(path,encoding='utf-8')):
        c=conv(r)
        if not c: bad+=1; continue
        if c['url'] in have or c['id'] in ids: dup+=1; continue
        have.add(c['url']); ids.add(c['id']); out.append(c)
    print('to add:',len(out),'dup:',dup,'invalid:',bad,flush=True)
    if not out: return
    blob=','.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in out)
    tmp=TARGET+'.tmp'
    with gzip.open(TARGET,'rt',encoding='utf-8') as f, gzip.open(tmp,'wt',encoding='utf-8',compresslevel=6) as w:
        carry=''
        while True:
            ch=f.read(1<<22)
            if not ch: break
            b=carry+ch
            if len(b)<=8: carry=b; continue
            w.write(b[:-8]); carry=b[-8:]
        assert carry.endswith(']}'), repr(carry)
        w.write(carry[:-2]+','+blob+']}')
    shutil.move(tmp,TARGET)
    print('appended',len(out))

if __name__=='__main__': main(sys.argv[1])
