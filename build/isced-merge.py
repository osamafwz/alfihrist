#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""دمج نواتج build/isced-kind.py في نفس شكل مخرجات build/isced.py بالظبط.

- صفوف كل كود بتتجمّع بالترتيب الأصلي (theses ثم books ثم articles، وكل نوع بترتيب السجلات).
- ملفات data/isced/ و data/isced.json بيتكتبوا في مجلد مؤقت ثم تبديل ذرّي.
- الذاكرة محدودة: الصفوف بتتقرأ من sqlite كود ورا كود وبتتكتب بثًّا من نصها المخزّن.
"""
import os, sys, json, sqlite3, shutil, importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTS = os.path.join(ROOT, 'data', 'isced.parts')
DB = '/tmp/isced-merge.db'
KINDS = ('theses', 'books', 'articles')

_spec = importlib.util.spec_from_file_location('isced', os.path.join(ROOT, 'build', 'isced.py'))
I = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(I)
BROAD, NARROW, DETAIL = I.BROAD, I.NARROW, I.DETAIL

for k in KINDS:
    for suf in ('.counts.json', '.samples.json', '.rows.jsonl', '.prov.jsonl'):
        p = os.path.join(PARTS, k + suf)
        if not os.path.exists(p):
            print('ناقص: ' + p, file=sys.stderr); sys.exit(1)

if os.path.exists(DB):
    os.remove(DB)
db = sqlite3.connect(DB)
db.execute('PRAGMA journal_mode=OFF')
db.execute('PRAGMA synchronous=OFF')
db.execute('CREATE TABLE rows(code TEXT, seq INTEGER, row TEXT)')
db.execute('CREATE TABLE prov(seq INTEGER, k TEXT, v TEXT)')
db.execute('CREATE TABLE codes(code TEXT PRIMARY KEY, first_seq INTEGER)')

order = []
seen = set()
seq = 0
psq = 0
batch = []
pbatch = []
for k in KINDS:
    with open(os.path.join(PARTS, k + '.rows.jsonl'), encoding='utf-8') as fh:
        for line in fh:
            line = line.rstrip('\n')
            code, rest = line.split(',', 1)
            code = code[2:-1]                      # ["code",[...]]  →  code (بدون الأقواس والعلامتين)
            rowtxt = rest[:-1]                     # [...]]          →  [...]
            if code not in seen:
                seen.add(code); order.append(code)
                db.execute('INSERT INTO codes(code, first_seq) VALUES(?,?)', (code, seq))
            batch.append((code, seq, rowtxt))
            seq += 1
            if len(batch) >= 20000:
                db.executemany('INSERT INTO rows(code, seq, row) VALUES(?,?,?)', batch); batch = []
    with open(os.path.join(PARTS, k + '.prov.jsonl'), encoding='utf-8') as fh:
        for line in fh:
            kv, v = line.rstrip('\n').split(',', 1)
            pbatch.append((psq, kv, v[:-1]))       # v = ["code","fld"]]  →  ["code","fld"]
            psq += 1
            if len(pbatch) >= 20000:
                db.executemany('INSERT INTO prov(seq, k, v) VALUES(?,?,?)', pbatch); pbatch = []
if batch:
    db.executemany('INSERT INTO rows(code, seq, row) VALUES(?,?,?)', batch)
if pbatch:
    db.executemany('INSERT INTO prov(seq, k, v) VALUES(?,?,?)', pbatch)
db.commit()
db.execute('CREATE INDEX ix_rows_code ON rows(code, seq)')
db.commit()
print('rows=%d prov=%d codes=%d' % (seq, psq, len(order)))

counts = {}
for k in KINDS:
    counts[k] = json.load(open(os.path.join(PARTS, k + '.counts.json'), encoding='utf-8'))
counts['articles']['classified'] = counts['books']['classified'] and counts['articles']['classified']

ldir = os.path.join(ROOT, 'data', 'isced.tmp')
final_dir = os.path.join(ROOT, 'data', 'isced')
if os.path.isdir(ldir):
    shutil.rmtree(ldir)
os.makedirs(ldir, exist_ok=True)


def write_rows(fh, cursor, limit=None):
    """يكتب مصفوفة JSON من نصوص الصفوف المخزّنة، بثًّا."""
    fh.write('[')
    n = 0
    for (txt,) in cursor:
        if limit and n >= limit:
            break
        if n:
            fh.write(',')
        fh.write(txt)
        n += 1
    fh.write(']')
    return n


list_files = {}
for code in order:
    with open(os.path.join(ldir, code + '.json'), 'w', encoding='utf-8') as fh:
        write_rows(fh, db.execute('SELECT row FROM rows WHERE code=? ORDER BY seq', (code,)),
                   5000 if code == 'unc' else None)
    list_files[code] = db.execute('SELECT count(*) FROM rows WHERE code=?', (code,)).fetchone()[0]

for lvl in (BROAD, NARROW, DETAIL):
    for c in lvl:
        if c and not os.path.exists(os.path.join(ldir, c + '.json')):
            with open(os.path.join(ldir, c + '.json'), 'w', encoding='utf-8') as fh:
                fh.write('[]')

for code in list(BROAD) + list(NARROW):
    if not code:
        continue
    with open(os.path.join(ldir, code + '.json'), 'w', encoding='utf-8') as fh:
        write_rows(fh, db.execute(
            'SELECT r.row FROM rows r JOIN codes c ON c.code=r.code '
            'WHERE r.code LIKE ? ORDER BY c.first_seq, r.seq', (code + '%',)))

maps = {}
for typ, src in (('t', 'tmap'), ('b', 'bmap'), ('a', 'amap')):
    m = {}
    for code, txt in db.execute(
            'SELECT r.code, r.row FROM rows r JOIN codes c ON c.code=r.code '
            "WHERE r.code!='unc' AND substr(r.row,3,1)=? ORDER BY c.first_seq, r.seq", (typ,)):
        m[json.loads(txt)[1]] = code
    with open(os.path.join(ldir, src + '.json'), 'w', encoding='utf-8') as fh:
        json.dump(m, fh, ensure_ascii=False, separators=(',', ':'))
    maps[src] = len(m)
    del m

with open(os.path.join(ldir, 'prov.json'), 'w', encoding='utf-8') as fh:
    fh.write('{')
    first = True
    for kv, v in db.execute('SELECT k, v FROM prov ORDER BY seq'):
        if not first:
            fh.write(',')
        fh.write(kv + ':' + v)
        first = False
    fh.write('}')

db.close()

if os.path.isdir(final_dir):
    shutil.rmtree(final_dir)
os.replace(ldir, final_dir)

out = {'taxonomy': {'broad': BROAD, 'narrow': NARROW, 'detail': DETAIL},
       'counts': counts, 'samples': [], 'list_files': list_files, 'maps': maps}
for k in KINDS:
    s = json.load(open(os.path.join(PARTS, k + '.samples.json'), encoding='utf-8'))
    out['samples'].extend(s[:12])
with open(os.path.join(ROOT, 'data/isced.json'), 'w', encoding='utf-8') as fh:
    json.dump(out, fh, ensure_ascii=False, indent=1)

for k in KINDS:
    c = counts[k]
    print('%s: total=%d classified=%d unclassified=%d' % (k, c['total'], c['classified'], c['total'] - c['classified']))
print('list_files=%d maps=%s samples=%d' % (len(list_files), maps, len(out['samples'])))

# تقسيم ملفات القوائم فورًا بعد الكتابة: بدون كده ملف مجال كبير بيرجع قائمة ضخمة
# (01.json كان ١٧٫٨ ميجا وبيخلّي صفحة التخصص تتعلّق) — الحل: التقسيم هنا مش بعدين.
try:
    import subprocess as _sp
    _sp.call(['python3', os.path.join(ROOT, 'build', 'isced-paginate.py')])
except Exception as _e:
    print('isced-paginate فشل: %s' % _e)
