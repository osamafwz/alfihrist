import json,subprocess,urllib.parse,time
ROOT='/downloads/alfihrist2'
A=json.load(open(ROOT+'/data/adab/authors.json',encoding='utf-8'))
missing=[a['name'] for sec in ('arabic','world') for a in A[sec] if not a.get('file')]
print('missing',len(missing),flush=True)
UA='alfihrist-site-builder/1.0 (contact: osamafwz@gmail.com)'
def sparql(q):
    url='https://query.wikidata.org/sparql?format=json&query='+urllib.parse.quote(q)
    for attempt in range(3):
        r=subprocess.run(['curl','-s','--max-time','90','-A',UA,'-H','Accept: application/sparql-results+json',url],capture_output=True,text=True)
        try:
            d=json.loads(r.stdout)
            return d
        except Exception:
            time.sleep(3)
    return {}
found={}
CH=40
for i in range(0,len(missing),CH):
    chunk=missing[i:i+CH]
    vals=' '.join('"%s"@ar'%n.replace('"','').replace('\\','') for n in chunk)
    q='''SELECT ?item ?label ?img WHERE {
      VALUES ?label { %s }
      ?item rdfs:label ?label .
      OPTIONAL { ?item wdt:P18 ?img }
    }'''%vals
    d=sparql(q)
    rows=((d.get('results') or {}).get('bindings') or [])
    for b in rows:
        lab=b['label']['value']
        img=(b.get('img') or {}).get('value')
        item=(b.get('item') or {}).get('value','')
        if lab in found: continue
        found[lab]={'img':img,'item':item}
    if i%200==0: print('chunk',i,'rows',len(rows),'found',len(found),flush=True)
    time.sleep(1.5)
json.dump(found,open('/tmp/wd_photos.json','w'),ensure_ascii=False,indent=1)
withimg=[k for k,v in found.items() if v.get('img')]
print('matched',len(found),'with P18',len(withimg))
