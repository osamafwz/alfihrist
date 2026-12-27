import json, gzip, os, re, random, glob
from collections import Counter
import numpy as np
ROOT='/downloads/alfihrist'; IDIR=ROOT+'/data/isced'
def rd(p):
    if p.endswith('.gz'): return json.load(gzip.open(p,'rt',encoding='utf-8'))
    if os.path.exists(p+'.gz'): return json.load(gzip.open(p+'.gz','rt',encoding='utf-8'))
    if os.path.exists(p): return json.load(open(p,encoding='utf-8'))
P=rd(IDIR+'/prov.json')
recs=[]
F12={}
for f in sorted(glob.glob(ROOT+'/data/rec/*.json*')):
    recs0=rd(f[:-3] if f.endswith('.gz') else f)
    if not recs0: continue
    for rid,d in recs0.items():
        recs.append(('t'+rid, d[0] or d[1] or ''))
        v=str(d[12]).strip() if len(d)>12 and d[12] else ''
        if v: F12['t'+rid]=v
for f in sorted(glob.glob(ROOT+'/data/books/meta/*.json*')):
    arr=rd(f[:-3] if f.endswith('.gz') else f)
    if isinstance(arr,list):
        for r in arr: recs.append(('b'+str(r[0]), r[1] if len(r)>1 else ''))
for f in sorted(glob.glob(ROOT+'/data/art/meta/*.json*')):
    arr=rd(f[:-3] if f.endswith('.gz') else f)
    if isinstance(arr,list):
        for r in arr: recs.append(('a'+str(r[0]), r[1] if len(r)>1 else ''))
print('records', len(recs), flush=True)
DIA=re.compile(r'[\u064B-\u0652\u0670\u0640]')
def norm(t):
    t=str(t or '').lower(); t=DIA.sub('',t)
    for a,b in (('أ','ا'),('إ','ا'),('آ','ا'),('ى','ي'),('ة','ه'),('ؤ','و'),('ئ','ي')): t=t.replace(a,b)
    t=re.sub(r'[^\w\u0621-\u064A]+',' ',t)
    return re.sub(r'\s+',' ',t).strip()
SRC={'src_dept','src_journal','src_subject','src_name'}
train=[]
for rid,title in recs:
    e=P.get(rid)
    if not e or e[1] not in SRC or len(e[0])!=4: continue
    nt=norm(title)
    if len(nt.split())>=4: train.append((nt,e[0]))
cnt=Counter(c for _,c in train)
keep={c for c,n in cnt.items() if n>=25}
train=[(t,c) for t,c in train if c in keep]
print('train docs', len(train), 'classes', len(keep), flush=True)
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score
X=[t for t,_ in train]; y=[c for _,c in train]
Xtr,Xte,ytr,yte=train_test_split(X,y,test_size=0.2,random_state=42,stratify=y)
vec=TfidfVectorizer(ngram_range=(1,2),min_df=3,sublinear_tf=True,max_features=60000)
Vtr=vec.fit_transform(Xtr); Vte=vec.transform(Xte)
clf=SGDClassifier(loss='log_loss',alpha=1e-5,max_iter=30,tol=1e-4,random_state=0).fit(Vtr,ytr)
pr=clf.predict(Vte); pb=clf.predict_proba(Vte).max(axis=1)
print('HOLDOUT acc={:.3f} macroF1={:.3f}'.format(accuracy_score(yte,pr), f1_score(yte,pr,average='macro')), flush=True)
yte_a=np.array(yte); pr_a=np.array(pr)
for th in (0.4,0.5,0.6,0.7,0.8):
    m=pb>=th
    print('  th={} cover={:.1%} acc={:.3f}'.format(th, m.mean(), accuracy_score(yte_a[m],pr_a[m]) if m.any() else 0), flush=True)
vecF=TfidfVectorizer(ngram_range=(1,2),min_df=3,sublinear_tf=True,max_features=60000)
VF=vecF.fit_transform(X); clfF=SGDClassifier(loss='log_loss',alpha=1e-5,max_iter=30,tol=1e-4,random_state=0).fit(VF,y)
NT=[norm(t) for _,t in recs]
VALL=vecF.transform(NT)
PR=clfF.predict_proba(VALL)
PA=clfF.classes_[PR.argmax(axis=1)]; QA=PR.max(axis=1)
cnt=Counter(y); BIG=cnt.most_common(1)[0][0]
print('largest class', BIG, cnt.most_common(3), flush=True)
VOC=vecF.vocabulary_
# موديل منفصل للنصوص غير العربية (قرار المولى ٧:١٨ م)
FOREIGN = None
try:
    import importlib.util as _ilu
    _sp = _ilu.spec_from_file_location('fm', os.path.join(ROOT, 'build', 'foreign_model.py'))
    _fm = _ilu.module_from_spec(_sp); _sp.loader.exec_module(_fm)
    _tr = []
    for _rid, _t in recs:
        _e = P.get(_rid)
        if _e and _e[1] in SRC and len(_e[0]) == 4 and _fm.is_foreign(_t):
            _n = norm(_t)
            if len(_n.split()) >= 4:
                _tr.append((_n, _e[0]))
    _cnt = Counter(c for _, c in _tr)
    _keep = {c for c, n in _cnt.items() if n >= 15}
    _tr = [(t, c) for t, c in _tr if c in _keep]
    if len(_tr) > 500:
        from sklearn.feature_extraction.text import TfidfVectorizer as _TV
        from sklearn.linear_model import SGDClassifier as _SG
        _v = _TV(ngram_range=(1, 2), min_df=2, sublinear_tf=True, max_features=40000)
        _c = _SG(loss='log_loss', alpha=1e-5, max_iter=40, tol=1e-4, random_state=0)
        _c.fit(_v.fit_transform([t for t, _ in _tr]), [c for _, c in _tr])
        FOREIGN = {'vec': _v, 'clf': _c, 'th': 0.7, 'fn': _fm.is_foreign}
        print('foreign model trained on', len(_tr), 'docs', flush=True)
except Exception as _ex:
    print('foreign model skipped:', _ex, flush=True)

B12={'العلوم الطبيعية':'05','الهندسة':'07','الاقتصاد وإدارة الأعمال':'04','الطب والعلوم الصحية':'09',
     'العلوم الاجتماعية والإعلام':'03','التربية والتعليم':'01','الآداب واللغات':'02',
     'علوم الحاسوب وتقنية المعلومات':'06','علم النفس والإرشاد':'03','الفنون والتصميم':'02',
     'القانون':'04','الشريعة والدراسات الإسلامية':'02','الزراعة والغذاء':'08','التربية الرياضية':'10'}
TH=0.6; MARGIN=0.15; TH12=0.4; out={}
dropped_short=dropped_vocab=dropped_margin=0
for i,(rid,title) in enumerate(recs):
    e=P.get(rid) or ['','']
    code,reason=e[0],e[1]
    if reason == 'anchor':
        out[rid]=(code,'anchor'); continue
    if reason in SRC:
        if QA[i]>=TH and PA[i]!=code:
            _b=B12.get(F12.get(rid,''),'')
            out[rid]=(_b,'src12_broad') if _b else ('','conflict')
        else:
            out[rid]=(code,reason)
        continue
    if QA[i]<TH:
        _b=B12.get(F12.get(rid,''),'')
        if _b and QA[i]>=TH12 and str(PA[i])[:2]==_b:
            out[rid]=(PA[i],'model_src12'); continue
        if _b:
            out[rid]=(_b,'src12_broad'); continue
        out[rid]=('', reason); continue
    nt=NT[i]; words=nt.split()
    if FOREIGN and FOREIGN['fn'](title):
        _fv = FOREIGN['vec'].transform([nt]); _fp = FOREIGN['clf'].predict_proba(_fv)[0]
        _fc = FOREIGN['clf'].classes_[_fp.argmax()]
        if _fp.max() >= FOREIGN['th']:
            out[rid]=(_fc,'model_foreign'); continue
        out[rid]=('','foreign_uncertain'); continue
    if len(words)<4:
        out[rid]=('', 'short'); dropped_short+=1; continue
    if not any(w in VOC for w in words):
        out[rid]=('', 'novocab'); dropped_vocab+=1; continue
    row=PR[i]; top2=row.argsort()[-2:]
    if PA[i]==BIG and (row[top2[1]]-row[top2[0]])<MARGIN:
        out[rid]=('', 'default_guard'); dropped_margin+=1; continue
    out[rid]=(PA[i],'model')
print('guards: short',dropped_short,'novocab',dropped_vocab,'default_guard',dropped_margin, flush=True)
json.dump(out, open(os.path.join(ROOT,'data','isced','ml_out.json'),'w'), ensure_ascii=False)
import joblib
joblib.dump({'vec':vecF,'clf':clfF,'th':TH,'classes':list(clfF.classes_)}, os.path.join(ROOT,'build','title_model.joblib'))
print('model saved', flush=True)
c=Counter(v[1] for v in out.values()); print('ASSIGN', dict(c), flush=True)
print('classified', sum(1 for v in out.values() if v[0]), 'of', len(recs), flush=True)
mod=[(out[r][0], t) for r,t in recs if out[r][1]=='model']
random.seed(77); s=random.sample(mod, min(100,len(mod)))
open('/tmp/ml_sample.txt','w',encoding='utf-8').write('\n'.join(f'{c}\t{t[:100]}' for c,t in s))
print('samples', len(s), flush=True)
