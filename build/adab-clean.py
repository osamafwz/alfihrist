#!/usr/bin/env python3
"""تنقية أسماء المؤلفين (أمر المولى): استبعاد الرافعين والمواقع والمؤسسات،
توحيد صيغة الفهرس «اللقب، الاسم» إلى «الاسم اللقب»، شيل الألقاب (د./أ.د)، ودمج التكرار.
يطلع /tmp/adab_candidates.json = {section:[{name, works}]} مرتب بالعدد."""
import gzip,json,re,unicodedata
from collections import defaultdict,Counter
A=json.load(open('data/adab/authors.json')); OVR=json.load(open('data/adab/genre-overrides.json'))
lib=[a['name'] for a in A['arabic']]+[a['name'] for a in A['world']]
def norm(s):
    s=unicodedata.normalize('NFKC',str(s or ''))
    s=re.sub(r'[\u064b-\u0652\u0670\u0640]','',s)
    s=s.replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ى','ي').replace('ة','ه')
    return re.sub(r'\s+',' ',s).strip()
STOP={'ابن','ابو','ابي','بن','امرؤ','ال','امرء'}
libidx=[(norm(n),[w for w in norm(n).split() if len(w)>2 and w not in STOP]) for n in lib]
UPLOADERS={'عبدالرحمن الشندويلي','ياسر الهادي حامد','عبدالرزاق','azk','yedali','maktbty','matnawi','e7saan.com','books4all','books4all.net','سرمد حاتم شكر','المهندس سرمد حاتم شكر السامرائي','مصورات النجدي','صفحات','الدكتور عبدالله عبدالرازق مسعود السعيد','احمد انور سيد احمد الجندي (مؤلف)','ابوعبدو البغل'}
GENERIC=re.compile(r'مجموعه من المؤلفين|مجموعة من المؤلفين|مؤلف غير محدد|مؤلف مجهول|غير معروف|مجهول|متنوع|مؤلفون|الادب العالمي|لسان العرب|فرسان البلاغ|المحكمه الاسلاميه|محكمة اسلامية|هيئه كبار|كبار العلماء|علماء|الشعراء الهذليين|فريق|جماعه|جماعة')
SITE=re.compile(r'\.(com|net|org|info|ws|tv|me)\b|www\.|books4all|maktbty|azk\b|yedali|matnawi|shamela|waqfeya|al-maktaba|archive\.org|\bpdf\b|مكتبة نور|نور دوت',re.I)
INST=re.compile(r'للصحافه|للصحافة|للنشر|للتوزيع|للطباعه|للطباعة|للاعلام|للإعلام|دار|مؤسسه|مجلس|حزب |حزب\b|جيش|هيئه|هيئة|اداره|إدارة|جروب|مدونه|مدونة|قناه|قناة|صفحه|صفحة|مجموعه|مجموعة|نخبه|نخبة|لجنه|لجنة|فكر وفلسفه|فكر وفلسفة|باحثين|دكاتره|دكاترة|دار |دارال|مؤسسه|مؤسسة|مركز|جامعه|جامعة|هيئه|هيئة|وزاره|وزارة|مجمع|مكتبه|مكتبة|اتحاد|جمعيه|جمعية|مجله|مجلة|صحيفه|صحيفة|لجنه|لجنة|كليه|كلية|معهد|نادي|رابطه|رابطة|university|press|institute|center|foundation|ministry|department|society|association|library')
BADNAME=re.compile(r'مؤلف مجهول|غير معروف|\(مؤلف\)|author|unknown|staff|editor|translator|مترجم|تحقيق|محقق')
HONOR=re.compile(r'^(?:ال)?(?:دكتور|دكتوره|دكتوراه|د|أ\.د|ا\.د|شيخ الاسلام|شيخ الإسلام|الامام|الإمام|prof|dr)\.?\s*')
def tidy(s):
    return (s.replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ى','ي').replace('ة','ه'))
def clean_name(raw):
    s=unicodedata.normalize('NFKC',str(raw or '')).strip()
    s=s.strip('"\'«»[] ')
    s=re.sub(r'[\u064b-\u0652\u0670\u0640]','',s)
    s=s.replace('،',',')
    if ',' in s:
        parts=[p.strip(' .') for p in s.split(',') if p.strip(' .')]
        if len(parts)==2:
            s=parts[1]+' '+parts[0]
        elif len(parts)>2:
            s=parts[1]+' '+parts[0]+' '+parts[2]
    s=re.sub(r'\s+',' ',s).strip(' .')
    prev=None
    while prev!=s:
        prev=s; s=HONOR.sub('',s).strip(' .')
    return s
def looks_person(s):
    if not s: return False
    if re.search(r'[0-9A-Za-z]', s): return False
    if SITE.search(s) or INST.search(s) or BADNAME.search(s) or GENERIC.search(s): return False
    if any(norm(u) in norm(s) for u in UPLOADERS): return False
    w=s.split()
    if len(w)<2 or len(w)>5: return False
    if any(len(x)<2 for x in w): return False
    return True
STUDY=re.compile(r'دراسه|دراسة|تحليليه|تحليلية|معجم|حضور|البنيه|بنية|نقد|مقارنه|مقارنة|منهج|قراءه|قراءة|بحث|ابحاث|أبحاث')
GENRE=[('شعر',re.compile(r'^(ديوان|قصائد|معلقات|مطولات|اشعار)(?=\s|$)|(^|\s)(ديوان شعري|قصائد|معلقات)(?=\s|$)')),
 ('مسرح',re.compile(r'مسرحيه|مسرحيات|^مسرح(?=\s|$)|دراما')),
 ('مذكرات',re.compile(r'(^|\s)مذكرات(?=\s|$)|مذكراتي|ذكرياتي|اوراقي|^حياتي|^رحل')),
 ('روايه',re.compile(r'روايه|روايات')),
 ('فكر',re.compile(r'فكر|فلسف|عقيد|عبقري|حضار|اخلاق|وجود|اسلام|اديان|اجتماع|سياس'))]
def genreOf(t,sub=''):
    t=re.sub(r'[_\-]+',' ',norm(t)+' '+norm(sub)); t=re.sub(r'\s+',' ',t).strip()
    if not t: return 'متفرقات'
    if STUDY.search(t): return 'فكر' if re.search(r'فكر|فلسف|عقيد|عبقري|حضار|اخلاق|وجود|اسلام|اديان|اجتماع|سياس',t) else 'متفرقات'
    if 'ديوان' in t and re.search(r'الرسائل|المبتدا|الانشاء|الخراج',t): return 'فكر' if re.search(r'تاريخ|فكر',t) else 'متفرقات'
    for g,rx in GENRE:
        if rx.search(t): return g
    return 'متفرقات'
def inlib(author):
    segs=[norm(s) for s in re.split(r'[,،;/]',author)]
    for name,keys in libidx:
        if not keys: continue
        sur=keys[-1]; rev=' '.join(reversed(keys))
        for sg in segs:
            w=sg.split()
            if sg==name or sg==rev: return True
            if w and len(w)<=3 and w[-1]==sur and all(k in sg for k in keys): return True
    return False
cnt=defaultdict(Counter); raw=defaultdict(Counter); surface={}
with gzip.open('data/master/books/books.jsonl.gz','rt',encoding='utf-8') as f:
    for line in f:
        r=json.loads(line)
        if not (r[10] or r[11]): continue
        a=str(r[2] or '').strip()
        if not a or inlib(a): continue
        g=OVR.get(r[0]) or genreOf(r[1],r[8])
        if g=='متفرقات': continue
        n=norm(a); raw[g][n]+=1
        c=clean_name(a)
        if not looks_person(c): continue
        k=norm(c)
        cnt[g][k]+=1
        if k not in surface or len(c)<len(surface[k]): surface[k]=c
out={}
for g in ('روايه','مسرح','مذكرات','شعر','فكر'):
    items=sorted(({'name':surface[k],'works':v} for k,v in cnt[g].items()),key=lambda x:-x['works'])
    out[g]=items
    print(g,'raw',len(raw[g]),'-> clean',len(items),'| >=3',sum(1 for x in items if x['works']>=3),'| >=2',sum(1 for x in items if x['works']>=2))
json.dump(out,open('/tmp/adab_candidates.json','w'),ensure_ascii=False,indent=1)
print('== فكر top 25 ==')
print(' | '.join(f"{x['name']}({x['works']})" for x in out['فكر'][:25]))
print('== روايه top 12 ==')
print(' | '.join(f"{x['name']}({x['works']})" for x in out['روايه'][:12]))
