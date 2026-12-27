#!/usr/bin/env python3
"""إدخال سجلات رسائل (JSON array) في data/master/theses.json.gz بأداة بثّ منخفضة الذاكرة.

الاستخدام: python3 scripts/theses-insert.py records.json [target]
لا يتحقق من التكرار — نظّف المعرّفات قبل الاستدعاء.
"""
import sys, gzip, json, shutil

def append(recs_path, target):
    recs=[r for r in json.load(open(recs_path,encoding='utf-8')) if r.get('id')]
    if not recs:
        print('appended 0'); return
    blob=','.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in recs)
    tmp=target+'.tmp'
    with gzip.open(target,'rt',encoding='utf-8') as f, gzip.open(tmp,'wt',encoding='utf-8',compresslevel=6) as w:
        carry=''
        while True:
            chunk=f.read(1<<22)
            if not chunk: break
            buf=carry+chunk
            if len(buf)<=8:
                carry=buf; continue
            w.write(buf[:-8]); carry=buf[-8:]
        assert carry.endswith(']}'), repr(carry)
        w.write(carry[:-2] + ',' + blob + ']}')
    shutil.move(tmp,target)
    print('appended',len(recs))

if __name__=='__main__':
    target=sys.argv[2] if len(sys.argv)>2 else 'data/master/theses.json.gz'
    append(sys.argv[1], target)
