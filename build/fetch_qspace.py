import json, re, time, urllib.request, urllib.parse, xml.etree.ElementTree as ET

NS={'oai':'http://www.openarchives.org/OAI/2.0/','dc':'http://purl.org/dc/elements/1.1/','oai_dc':'http://www.openarchives.org/OAI/2.0/oai_dc/'}
BASE='https://qspace.qu.edu.qa/server/oai/request'
SET='com_10576_33'

def get(url):
    req=urllib.request.Request(url, headers={'User-Agent':'AlFihrist/0.1 (+build script)'})
    for i in range(4):
        try:
            return urllib.request.urlopen(req, timeout=60).read()
        except Exception as e:
            print('retry',i,e); time.sleep(3)
    raise SystemExit('failed '+url)

records={}
url=BASE+'?'+urllib.parse.urlencode({'verb':'ListRecords','metadataPrefix':'oai_dc','set':SET})
pages=0
while url and len(records)<1100:
    raw=get(url); pages+=1
    root=ET.fromstring(raw)
    for rec in root.iter('{http://www.openarchives.org/OAI/2.0/}record'):
        hdr=rec.find('oai:header',NS)
        if hdr is not None and hdr.get('status')=='deleted': continue
        ident=hdr.find('oai:identifier',NS).text
        dc=rec.find('.//oai_dc:dc',NS)
        if dc is None: continue
        d={}
        for el in dc:
            tag=el.tag.split('}')[-1]
            d.setdefault(tag,[]).append((el.text or '').strip())
        sets=[s.text for s in hdr.findall('oai:setSpec',NS)]
        d['_sets']=sets; d['_oai']=ident
        handle=ident.split(':')[-1]
        records[handle]=d
    tok=root.find('.//oai:resumptionToken',NS)
    url = BASE+'?'+urllib.parse.urlencode({'verb':'ListRecords','resumptionToken':tok.text}) if (tok is not None and tok.text) else None
    print('page',pages,'total',len(records), flush=True)

json.dump(records, open('/tmp/qspace_raw.json','w'), ensure_ascii=False)
print('RAW', len(records))
