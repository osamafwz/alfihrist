#!/usr/bin/env python3
"""دمج دفعات مستودعات (title/record_url/pdf...) في الماستر بمخطط موحّد.
الاستخدام: python3 scripts/merge-repo.py --prefix damascus --source damascus --country "سوريا" file1.json [file2.json ...]
"""
import sys, gzip, json, re, shutil, hashlib, argparse

TARGET='data/master/theses.json.gz'
DEG={'دكتوراه':'phd','ماجستير':'ma','ma':'ma','phd':'phd','master':'ma','phd.':'phd'}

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

def clean(s): return re.sub(r'\s+',' ',(s or '').replace('\u200f','').replace('\u200e','')).strip(' ,;')

def conv(r,prefix,source,country):
    url=(r.get('record_url') or r.get('url') or '').strip()
    if not url: return None
    y=r.get('year'); year=None
    if isinstance(y,str) and y.isdigit() and len(y)==4 and 1900<=int(y)<=2030: year=int(y)
    elif isinstance(y,int) and 1900<=y<=2030: year=y
    try: skb=int(float(r.get('size_mb') or 0)*1024)
    except Exception: skb=0
    sup=r.get('advisor') or r.get('supervisors') or []
    if isinstance(sup,str): sup=[sup] if sup.strip() else []
    subs=r.get('subjects') or ([r['subject']] if r.get('subject') else [])
    if isinstance(subs,str): subs=[subs]
    deg=clean(r.get('degree'))
    return {
        'id':prefix+'-'+hashlib.sha1(url.encode()).hexdigest()[:16],
        'title':clean(r.get('title')), 'title_en':clean(r.get('title_en')),
        'author':clean(r.get('author')),
        'supervisors':[clean(x) for x in sup if clean(x)],
        'abstract':(r.get('abstract') or '').strip(),
        'year':year, 'degree':DEG.get(deg,deg if deg in ('ma','phd') else ''),
        'language':(r.get('language') or '').strip() if (r.get('language') or '') in ('ar','en','fr') else '',
        'university':clean(r.get('publisher') or r.get('university')),
        'country':clean(r.get('country')) or country,
        'college':clean(r.get('dept') or r.get('college') or ''),
        'subjects':[clean(x) for x in subs if clean(x)],
        'url':url, 'download':(r.get('pdf') or r.get('download') or '').strip(),
        'format':'application/pdf', 'size_kb':skb, 'source':source, 'topic':'',
    }

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--prefix',required=True); ap.add_argument('--source',required=True)
    ap.add_argument('--country',default=''); ap.add_argument('files',nargs='+')
    a=ap.parse_args()
    have=existing_urls(TARGET); print('master urls:',len(have),flush=True)
    out=[]; dup=0; bad=0; ids=set()
    for p in a.files:
        rows=json.load(open(p,encoding='utf-8'))
        for r in rows:
            c=conv(r,a.prefix,a.source,a.country)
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

if __name__=='__main__': main()
