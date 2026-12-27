#!/usr/bin/env python3
"""فلتر نشر الرسائل: master -> data/theses.json.gz، بثّ سجل سجل (ذاكرة منخفضة).

القاعدة: يُحفظ السجل لو عنده رابط ملف (download) أو ملخص (abstract).
الاستخدام: python3 scripts/theses-filter.py [master] [out]
"""
import sys, gzip, json, re, os
from record_types import route

def main(src='data/master/theses.json.gz', dst='data/theses.json.gz'):
    dec=json.JSONDecoder()
    recs_tmp=dst+'.recs'
    kept=0; dropped=0
    digital = {}
    with gzip.open(src,'rt',encoding='utf-8') as f, open(recs_tmp,'w',encoding='utf-8') as r:
        buf=''
        while '"records"' not in buf or '[' not in buf:
            c=f.read(1<<20)
            if not c: raise SystemExit('head not found')
            buf+=c
        i=buf.index('[', buf.index('"records"'))
        head=buf[:i+1]
        buf=buf[i+1:]
        pos=0
        while True:
            n=len(buf)
            while pos<n and buf[pos] in ', \n\r\t': pos+=1
            if pos>=n or buf[pos]==']':
                c=f.read(1<<22)
                if not c: break
                buf=buf[pos:]+c; pos=0; continue
            if buf[pos]!='{':
                c=f.read(1<<22)
                if not c: break
                buf=buf[pos:]+c; pos=0; continue
            try:
                obj,end=dec.raw_decode(buf,pos)
            except ValueError:
                c=f.read(1<<22)
                if not c: raise SystemExit('truncated element')
                buf=buf[pos:]+c; pos=0; continue
            pos=end
            keep = bool((obj.get('download') or '').strip() or (obj.get('abstract') or '').strip())
            # سجلات توصيل للمصدر (بنك المعرفة/دار المنظومة): مفيش ملف عندنا ولا ملخص،
            # بس رابط السجل هو المحتوى. بتتحفظ بعلامة link_only صريحة.
            if not keep and obj.get('link_only') and (obj.get('url') or '').strip().startswith('http'):
                keep = True
            # بروتوكول المولى: «رسالة كاملة بملف التحميل» — سجلات بنك المعرفة بدون ملف
            # تفضل في الماستر ومش تتنشر.
            if obj.get('source') == 'mandumah' and not (obj.get('download') or '').strip():
                keep = False
            # سجلات محجوبة عند المصدر: تتنشر بعلامة restricted بدون زرار تحميل (قرار المولى: ما نحذفش حاجة)
            if obj.get('restricted'):
                keep = True
            # البروتوكول العام: مفيش نشر لسجل رسالة بدون ملف كامل
            if not (obj.get('download') or '').strip() and not obj.get('restricted'):
                keep = False
            # عين شمس مستودعها معاينات ١٥ صفحة — تُعلَّم كمعاينة صريحة مش ملف كامل
            if obj.get('source') == 'asu' and not obj.get('file_type'):
                obj['file_type'] = 'preview_15_pages'
            ft = obj.get('file_type') or ''
            if ft:
                obj['file_type_ar'] = obj.get('file_type_ar') or (
                    'ملف كامل' if ft == 'full' else 'معاينة ١٥ صفحة' if ft == 'preview_15_pages' else 'ملخص')
            if obj.get('dead_source'):
                dropped += 1
                continue
            typ = route(obj)
            if typ != 'thesis':
                rid = obj['id']
                entry = {k: obj[k] for k in ('id','title','author','year','url','download','pages','source','file_type') if k in obj}
                entry['collection'] = obj.get('collection') or obj.get('college') or ''
                entry['record_type'] = typ
                digital.setdefault(rid, entry)
                continue
            if keep:
                r.write(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n')
                kept+=1
            else:
                dropped+=1
    head=re.sub(r'"count"\s*:\s*\d+', '"count":%d'%kept, head, count=1)
    tmp=dst+'.tmp'
    with gzip.open(tmp,'wt',encoding='utf-8',compresslevel=6) as w, open(recs_tmp,'r',encoding='utf-8') as r:
        w.write(head)
        first=True
        for line in r:
            line=line.rstrip('\n')
            if not line: continue
            w.write(('' if first else ',')+line)
            first=False
        w.write(']}')
    os.replace(tmp,dst)
    os.remove(recs_tmp)
    if src == 'data/master/theses.json.gz' and dst == 'data/theses.json.gz':
        manifest = 'data/digital-collections.json'
        with open(manifest + '.stage', 'w', encoding='utf-8') as out:
            json.dump(list(digital.values()), out, ensure_ascii=False, separators=(',', ':'))
        os.replace(manifest + '.stage', manifest)
    print(json.dumps({'kept':kept,'dropped':dropped,'digital_collections':len(digital)}))

if __name__=='__main__':
    main(*sys.argv[1:])
