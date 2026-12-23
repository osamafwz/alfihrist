#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""مسار mt: ترجمة عناوين السجلات غير المصنّفة (ar→en) ثم تصنيف النص الإنجليزي.

- يعمل على دفعات ويسجّل كل ترجمة في /downloads/mt_trans.jsonl (قابل للاستئناف).
- بعد الترجمة: يصنّف بموديل مدرَّب على العناوين غير العربية (نفس منطق foreign_model)
  ويكتب data/isced/mt_out.json = {rid: [code, 'mt']} للسجلات اللي ثقتها >= 0.6.
"""
import json, gzip, os, re, sys, time, glob
from collections import Counter

ROOT = '/downloads/alfihrist'
IDIR = ROOT + '/data/isced'
TR = '/downloads/mt_trans.jsonl'
os.environ.setdefault('HF_HOME', '/downloads/hf')
DIA = re.compile(r'[\u064B-\u0652\u0670\u0640]')


def norm(t):
    t = str(t or '').lower()
    t = DIA.sub('', t)
    for a, b in (('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        t = t.replace(a, b)
    t = re.sub(r'[^\w\u0621-\u064A]+', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def rd(p):
    p = p[:-3] if p.endswith('.gz') else p
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    return json.load(open(p, encoding='utf-8'))


def pending():
    P = rd(IDIR + '/prov.json')
    done = set()
    if os.path.exists(TR):
        with open(TR, encoding='utf-8') as fh:
            for line in fh:
                try:
                    done.add(json.loads(line)['k'])
                except Exception:
                    pass
    out = []
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/rec/*.json*'))):
        for rid, d in rd(f).items():
            k = 't' + str(rid)
            if k in done:
                continue
            e = P.get(k) or ['', '']
            if e[0]:
                continue
            t = (d[0] or d[1] or '').strip()
            if len(t) < 8:
                continue
            out.append((k, t))
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/art/meta/*.json*'))):
        for r in rd(f):
            k = 'a' + str(r[0])
            if k in done:
                continue
            e = P.get(k) or ['', '']
            if e[0]:
                continue
            t = str(r[1] or '').strip()
            if len(t) < 8:
                continue
            out.append((k, t))
    return out


def translate(batch_titles, tok, mdl, torch):
    b = tok(batch_titles, return_tensors='pt', padding=True, truncation=True, max_length=96)
    with torch.no_grad():
        out = mdl.generate(**b, max_new_tokens=48, num_beams=1)
    return tok.batch_decode(out, skip_special_tokens=True)


def main():
    budget = float(sys.argv[1]) if len(sys.argv) > 1 else 90.0
    rows = pending()
    print('pending', len(rows), flush=True)
    if not rows:
        return classify()
    import torch
    torch.set_num_threads(1)
    from transformers import MarianMTModel, MarianTokenizer
    name = 'Helsinki-NLP/opus-mt-ar-en'
    tok = MarianTokenizer.from_pretrained(name)
    mdl = MarianMTModel.from_pretrained(name)
    mdl.eval()
    t0 = time.time()
    B = 96
    n = 0
    with open(TR, 'a', encoding='utf-8') as fh:
        for i in range(0, len(rows), B):
            if time.time() - t0 > budget:
                break
            chunk = rows[i:i + B]
            try:
                trs = translate([t for _, t in chunk], tok, mdl, torch)
            except Exception as e:
                print('batch error', e, flush=True)
                continue
            for (k, src), en in zip(chunk, trs):
                fh.write(json.dumps({'k': k, 'ar': src[:300], 'en': en[:300]}, ensure_ascii=False) + '\n')
                n += 1
            fh.flush()
    dt = time.time() - t0
    print('translated %d in %.1fs (%.1f/s)' % (n, dt, n / max(dt, 1e-9)), flush=True)
    if n and (len(rows) - n) > 0:
        print('remaining', len(rows) - n, flush=True)
    else:
        classify()


def classify():
    """تصنيف الترجمة بموديل العناوين غير العربية (th=0.6)."""
    import joblib
    M = joblib.load(ROOT + '/build/foreign_model.joblib') if os.path.exists(ROOT + '/build/foreign_model.joblib') else None
    rows = [json.loads(l) for l in open(TR, encoding='utf-8')]
    if M is None:
        print('no foreign_model.joblib'); return
    vec, clf = M['vec'], M['clf']
    X = vec.transform([norm(r['en']) for r in rows])
    PR = clf.predict_proba(X)
    import numpy as np
    CL = clf.classes_
    out = {}
    for i, r in enumerate(rows):
        j = int(np.argmax(PR[i]))
        if PR[i][j] >= 0.6:
            out[r['k']] = [str(CL[j]), 'mt']
    json.dump(out, open(IDIR + '/mt_out.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print('mt classified', len(out), 'of', len(rows), flush=True)


if __name__ == '__main__':
    main()
