#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""موديل منفصل للعناوين غير العربية (فرنسي/إسباني/ألماني...).

يقيس دقة الموديل المنفصل على اختبار محجوز، ويقارنها بعتبة أعلى للموديل العام.
"""
import json, gzip, os, re, glob, random
from collections import Counter
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score

ROOT = '/downloads/alfihrist'
IDIR = ROOT + '/data/isced'
DIA = re.compile(r'[\u064B-\u0652\u0670\u0640]')
AR = re.compile(r'[\u0621-\u064A]')


def rd(p):
    p = p[:-3] if p.endswith('.gz') else p
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    return json.load(open(p, encoding='utf-8'))


def norm(t):
    t = str(t or '').lower()
    t = DIA.sub('', t)
    for a, b in (('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        t = t.replace(a, b)
    t = re.sub(r'[^\w\u0621-\u064A]+', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def is_foreign(title):
    t = str(title or '')
    letters = [c for c in t if c.isalpha()]
    if len(letters) < 4:
        return False
    ar = len(AR.findall(t))
    return (ar / max(1, len(letters))) < 0.15


def main():
    P = rd(IDIR + '/prov.json')
    recs = []
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/rec/*.json*'))):
        for rid, d in rd(f).items():
            recs.append(('t' + str(rid), d[0] or d[1] or ''))
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/books/meta/*.json*'))):
        for r in rd(f):
            recs.append(('b' + str(r[0]), r[1] if len(r) > 1 else ''))
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/art/meta/*.json*'))):
        for r in rd(f):
            recs.append(('a' + str(r[0]), r[1] if len(r) > 1 else ''))
    SRC = {'src_dept', 'src_journal', 'src_subject', 'src_name'}
    train = []
    for rid, title in recs:
        e = P.get(rid)
        if not e or e[1] not in SRC or len(e[0]) != 4:
            continue
        if not is_foreign(title):
            continue
        nt = norm(title)
        if len(nt.split()) >= 4:
            train.append((nt, e[0]))
    cnt = Counter(c for _, c in train)
    keep = {c for c, n in cnt.items() if n >= 15}
    train = [(t, c) for t, c in train if c in keep]
    print('foreign train docs', len(train), 'classes', len(keep), flush=True)
    if len(train) < 200:
        print('NOT ENOUGH DATA'); return
    X = [t for t, _ in train]; y = [c for _, c in train]
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.25, random_state=7, stratify=y)
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True, max_features=40000)
    clf = SGDClassifier(loss='log_loss', alpha=1e-5, max_iter=40, tol=1e-4, random_state=0)
    clf.fit(vec.fit_transform(Xtr), ytr)
    pb = clf.predict_proba(vec.transform(Xte))
    pr = clf.classes_[pb.argmax(axis=1)]
    conf = pb.max(axis=1)
    print('HOLDOUT acc={:.3f}'.format(accuracy_score(yte, pr)), flush=True)
    for th in (0.4, 0.5, 0.6, 0.7, 0.8):
        m = conf >= th
        print('  th={} cover={:.1%} acc={:.3f}'.format(th, m.mean(), accuracy_score(np.array(yte)[m], np.array(pr)[m]) if m.any() else 0), flush=True)
    json.dump({'docs': len(train), 'classes': len(keep),
               'holdout_acc': float(accuracy_score(yte, pr))}, open('/tmp/foreign_eval.json', 'w'))


if __name__ == '__main__':
    main()
