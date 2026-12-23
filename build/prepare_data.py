import json, re, glob, html, unicodedata
import xml.etree.ElementTree as ET

NS={'oai':'http://www.openarchives.org/OAI/2.0/','oai_dc':'http://www.openarchives.org/OAI/2.0/oai_dc/'}

# --- collection / college names from ListSets
sets={}
for fn in glob.glob('/tmp/sets*.xml'):
    s=open(fn,encoding='utf-8').read()
    for spec,name in re.findall(r'<setSpec>(.*?)</setSpec>\s*<setName>(.*?)</setName>',s,re.S):
        sets[spec]=html.unescape(name).strip()

AR=re.compile(r'[\u0600-\u06FF]')
def clean(t):
    if not t: return ''
    t=t.replace('\r',' ')
    t=re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]',' ',t)
    t=re.sub(r'[ \t]+',' ',t)
    t=re.sub(r'\s*\n\s*',' ',t)
    return t.strip()

DEG={'master thesis':'ماجستير','master dissertation':'ماجستير','phd thesis':'دكتوراه','phd dissertation':'دكتوراه','doctoral':'دكتوراه','master':'ماجستير','thesis':'رسالة'}

recs=[]
for fn in sorted(glob.glob('/tmp/qp/p*.xml')):
    root=ET.parse(fn).getroot()
    for rec in root.iter('{http://www.openarchives.org/OAI/2.0/}record'):
        hdr=rec.find('oai:header',NS)
        if hdr is None or hdr.get('status')=='deleted': continue
        ident=hdr.find('oai:identifier',NS).text
        dc=rec.find('.//oai_dc:dc',NS)
        if dc is None: continue
        d={}
        for el in dc:
            tag=el.tag.split('}')[-1]
            d.setdefault(tag,[]).append(clean(html.unescape(el.text or '')))
        handle=ident.split(':')[-1]
        num=handle.split('/')[-1]
        titles=[t for t in d.get('title',[]) if t]
        if not titles: continue
        # pick arabic title first, else longest
        ar_titles=[t for t in titles if AR.search(t)]
        title_ar=ar_titles[0] if ar_titles else ''
        title_en=''
        for t in titles:
            if not AR.search(t) and len(t)>10 and t!=title_ar:
                title_en=t; break
        if not title_ar:
            title_ar=titles[0]
        descs=[x for x in d.get('description',[]) if x]
        abs_ar=next((x for x in descs if AR.search(x) and len(x)>120), '')
        abs_en=next((x for x in descs if not AR.search(x) and len(x)>120), '')
        if not abs_ar:
            abs_ar=next((x for x in descs if len(x)>120), '')
        if not abs_en:
            abs_en=next((x for x in descs if len(x)>120 and x!=abs_ar), '')
        dates=[x for x in d.get('date',[]) if x]
        year=''
        for x in dates:
            m=re.match(r'^(\d{4})(?:-\d{2})?$',x)
            if m: year=m.group(1); break
        if not year:
            for x in dates:
                m=re.match(r'^(\d{4})',x)
                if m: year=m.group(1); break
        types=[x.lower() for x in d.get('type',[])]
        degree=''
        for t in types:
            if t in DEG: degree=DEG[t]; break
        if not degree:
            for t in types:
                if 'master' in t: degree='ماجستير'; break
                if 'phd' in t or 'doctor' in t: degree='دكتوراه'; break
        specs=hdr.findall('oai:setSpec',NS)
        spec=[s.text for s in specs]
        colleges=[sets[s] for s in spec if s in sets and 'College' in sets[s]]
        college=colleges[0] if colleges else ''
        lang=(d.get('language') or [''])[0].lower()
        if lang not in ('ar','en'):
            lang='ar' if AR.search(title_ar) else 'en'
        contrib=[c for c in d.get('contributor',[]) if c]
        recs.append({
          'id':'qu-'+num,'handle':handle,
          'title':title_ar,'title_en':title_en,
          'author':(d.get('creator') or [''])[0],
          'supervisors':contrib,
          'university':'جامعة قطر','university_en':'Qatar University',
          'college':college,
          'year':year,'degree':degree,'language':lang,
          'subjects':[s for s in d.get('subject',[]) if s][:8],
          'abstract':abs_ar,'abstract_en':abs_en,
          'url':'https://hdl.handle.net/'+handle,
          'pdf':'',
          'access':(d.get('accessType') or [''])[0],
          'format':(d.get('format') or [''])[0],
        })

print('parsed', len(recs))
print('colleges', len({r['college'] for r in recs}), sorted({r['college'] for r in recs})[:8])
print('langs', {l:sum(1 for r in recs if r['language']==l) for l in ('ar','en')})
print('with abstract', sum(1 for r in recs if len(r['abstract'])>250))

# --- selection: 480 records, arabic-heavy, spread over years & colleges, unique titles
seen=set(); pool=[]
for r in sorted(recs, key=lambda r:(-len(r['abstract']), r['id'])):
    k=re.sub(r'\s+','',r['title'])[:60]
    if k in seen: continue
    seen.add(k); pool.append(r)

sel=[]; per_college={}; per_year={}
target=480
def ok(r):
    c=r['college'] or 'other'; y=r['year'] or 'x'
    if per_college.get(c,0)>=90: return False
    if per_year.get(y,0)>=60: return False
    return True
# pass 1: arabic with good abstract
for r in pool:
    if len(sel)>=target: break
    if r['language']=='ar' and len(r['abstract'])>300 and ok(r):
        sel.append(r); per_college[r['college'] or 'other']=per_college.get(r['college'] or 'other',0)+1; per_year[r['year'] or 'x']=per_year.get(r['year'] or 'x',0)+1
# pass 2: english
for r in pool:
    if len(sel)>=target: break
    if r['language']=='en' and len(r['abstract'])>300 and r not in sel and ok(r):
        sel.append(r); per_college[r['college'] or 'other']=per_college.get(r['college'] or 'other',0)+1; per_year[r['year'] or 'x']=per_year.get(r['year'] or 'x',0)+1
# pass 3: anything left
for r in pool:
    if len(sel)>=target: break
    if r not in sel:
        sel.append(r)
sel.sort(key=lambda r:(-int(r['year'] or 0), r['title']))

data={'meta':{
  'name':'الفهرست','name_en':'Al-Fihrist',
  'source':'QSpace — مستودع جامعة قطر',
  'source_url':'https://qspace.qu.edu.qa',
  'source_set':'com_10576_33 — Student Thesis & Dissertations',
  'method':'OAI-PMH (metadataPrefix=oai_dc)',
  'fetched_at':'2026-12-13',
  'license_note':'الميتاداتا من مستودع مفتوح الوصول؛ حقوق النصوص لأصحابها.',
  'count':len(sel)},
 'records':sel}
json.dump(data, open('data/theses.json','w'), ensure_ascii=False, indent=1)
print('SELECTED', len(sel))
print('years', sorted({r['year'] for r in sel})[:5], '...', sorted({r['year'] for r in sel})[-5:])
print('degrees', {d:sum(1 for r in sel if r['degree']==d) for d in {r['degree'] for r in sel}})
print('langs', {l:sum(1 for r in sel if r['language']==l) for l in ('ar','en')})
print('colleges', {c:sum(1 for r in sel if r['college']==c) for c in {r['college'] for r in sel}})
print('no abstract', sum(1 for r in sel if len(r['abstract'])<200))
print('sample', json.dumps(sel[0], ensure_ascii=False)[:600])
