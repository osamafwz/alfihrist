#!/usr/bin/env python3
"""Merge ACO book batches (key = id) into data/books/ + shards.

Store:  data/books/books.jsonl.gz
Shards: data/books/meta/<2hex>.json   positional records
        data/books/manifest.json      counts + facets + latest

Record: [id, title, author, publisher, place, date, language, pages,
         subject, handle, pdf_lo, pdf_hi, provider, sizes, file_kind]

file_kind: 'images' لو ملف السجل صور (مش PDF) — بيتحكم في نص زرار التحميل في الواجهة.
           فاضي = PDF. الحقل بيتبعت في الدفعة باسم file_kind ويتخزن كعنصر 15.
"""
import argparse, gzip, json, os, re, hashlib, html, sys as _sys
_sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import blocklist

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
WS = re.compile(r'\s+')


def clean(s, n=0):
    if not s:
        return ''
    s = html.unescape(str(s))
    s = WS.sub(' ', s).strip()
    return s[:n].rstrip() if n and len(s) > n else s


def shard_of(i):
    return hashlib.md5(i.encode('utf-8')).hexdigest()[:2]


def rec(b):
    sizes = b.get('pdf_sizes') or []
    # كشيدة U+0640 ممنوعة في أي عنوان يدخل الماستر
    return [clean(b.get('id')), clean(b.get('title'), 600).replace('\u0640', ''), clean(b.get('author'), 400).replace('\u0640', ''),
            clean(b.get('publisher'), 300), clean(b.get('place'), 120), clean(b.get('date'), 40),
            clean(b.get('language'), 40), clean(b.get('pages'), 20), clean(b.get('subject'), 500),
            clean(b.get('handle')), clean(b.get('pdf_lo')), clean(b.get('pdf_hi')),
            clean(b.get('provider'), 200), ';'.join(clean(x, 20) for x in sizes),
            clean(b.get('file_kind'), 20)]


def load():
    recs = {}
    if os.path.exists(MASTER):
        with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if line:
                    r = json.loads(line)
                    recs[r[0]] = r
    return recs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--batch', nargs='*', default=[])
    ap.add_argument('--verified-file', default='')
    ap.add_argument('--author-fill', default='')
    ap.add_argument('--author-set', default='')
    ap.add_argument('--author-clear', default='')
    a = ap.parse_args()
    os.makedirs(BK, exist_ok=True)
    recs = load()
    before = len(recs)
    for p in a.batch:
        rows = json.load(open(p, encoding='utf-8'))
        added = dup = blocked = 0
        rejected_incomplete = 0
        rejected_sample = []
        for b in rows:
            i = clean(b.get('id'))
            if not i:
                continue
            # بوابة (قاعدة المولى، تعديل 2026-12-19): الشرط بقى «فيه رابط ملف».
            # حقل الصفحات اختياري في كل السجلات — نقص الميتاداتا مش دليل إن الملف مقتطع.
            # (اتأكد بالفحص: سجل بلا pages طلع 492 صفحة و265 ميجا سليم.)
            pg = str(b.get('pages', '')).strip()
            is_img = str(b.get('file_kind') or '').strip().lower() in ('images', 'image', 'img')
            has_file = bool(str(b.get('pdf_lo') or '').strip() or str(b.get('pdf_hi') or '').strip())
            if not has_file:
                rejected_incomplete += 1
                if len(rejected_sample) < 5:
                    rejected_sample.append(i)
                continue
            # الصفر يتشال (يتخزّن فاضي) عشان مايتعرضش «٠» في الواجهة
            if pg.isdigit() and int(pg) == 0:
                b['pages'] = ''
            if blocklist.blocked_text(b.get('author')) or blocklist.blocked_id(i):   # الحظر على المؤلف بس (قاعدة المولى ٢٥ ديسمبر)
                blocked += 1
                continue
            if i in recs:
                dup += 1
                continue
            recs[i] = rec(b)
            added += 1
        print(f'{os.path.basename(p)}: rows={len(rows)} added={added} dup={dup} '
              f'rejected_incomplete={rejected_incomplete} blocked={blocked}'
              + (f' sample={rejected_sample}' if rejected_sample else ''), flush=True)

    # استبدال حالة التحقق للسجلات الموجودة (الملف التراكمي بيفوز على القديم)
    upd = 0
    if a.verified_file:
        vmap = {}
        for line in open(a.verified_file, encoding='utf-8'):
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            if r.get('_id'):
                vmap['waqfeya-' + r['_id']] = (bool(r.get('verified')), clean(r.get('pdf_url')))
        for i, row in recs.items():
            if i not in vmap:
                continue
            ok, pdf = vmap[i]
            new = pdf if ok else ''
            if row[10] != new:
                row[10] = new
                row[11] = ''
                upd += 1
        print('verified-file: %d records checked, %d updated' % (len(vmap), upd), flush=True)

    # تعبئة مؤلف فاضي من مصدر مطابق بالعنوان (نور): ما نلمسش مؤلف موجود
    if getattr(a, 'author_fill', ''):
        amap = {}
        for r in json.load(open(a.author_fill, encoding='utf-8')):
            if r.get('id') and (r.get('author') or '').strip():
                amap[r['id']] = clean(r['author'], 400)
        af = 0
        for i, row in recs.items():
            if i in amap and not (row[2] or '').strip():
                row[2] = amap[i]
                af += 1
        print('author-fill: %d سجل اتعبّى مؤلفه' % af, flush=True)

    # تصليح حقل المؤلف: شيل بادئة Author: واحتفظ بالاسم، وفضّي القيم اللي مش اسم شخص
    if getattr(a, 'author_set', '') or getattr(a, 'author_clear', ''):
        st = fx = 0
        if getattr(a, 'author_set', ''):
            smap = {r['id']: clean(r['new'], 400) for r in json.load(open(a.author_set, encoding='utf-8')) if r.get('id') and (r.get('new') or '').strip()}
            for i, row in recs.items():
                if i in smap and smap[i] and row[2] != smap[i]:
                    row[2] = smap[i]; st += 1
        if getattr(a, 'author_clear', ''):
            cids = set(json.load(open(a.author_clear, encoding='utf-8')))
            for i, row in recs.items():
                if i in cids and (row[2] or '').strip():
                    row[2] = ''; fx += 1
        print('author-fix: %d بادئة اتشالت · %d قيمة مش اسم شخص اتفضّت' % (st, fx), flush=True)

    # master
    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for i in sorted(recs):
            f.write(json.dumps(recs[i], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, MASTER)

    # shards
    md = os.path.join(BK, 'meta')
    os.makedirs(md, exist_ok=True)
    for n in os.listdir(md):
        os.remove(os.path.join(md, n))
    shards = {}
    for i in sorted(recs):
        shards.setdefault(shard_of(i), []).append(recs[i])
    for s, rows in shards.items():
        raw = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        with open(os.path.join(md, s + '.json'), 'wb') as fh:
            fh.write(raw)
        # الموقع بيقرا .json.gz (وgit بيتتبَّع النسخة المضغوطة) — لازم الاتنين يتكتبوا
        with gzip.open(os.path.join(md, s + '.json.gz'), 'wb') as fh:
            fh.write(raw)

    # manifest
    prov, lang, years = {}, {}, {}
    with_pdf = 0
    for r in recs.values():
        prov[r[12]] = prov.get(r[12], 0) + 1
        lang[r[6]] = lang.get(r[6], 0) + 1
        y = (r[5] or '')[:4]
        if y.isdigit():
            years[y] = years.get(y, 0) + 1
        if r[10] or r[11]:
            with_pdf += 1
    latest = sorted(recs.values(), key=lambda r: (r[5] or '', r[0]), reverse=True)[:120]
    mf = {
        'count': len(recs), 'withPdf': with_pdf, 'updated': '2026-12-14',
        'providers': sorted(prov.items(), key=lambda kv: -kv[1]),
        'languages': sorted(lang.items(), key=lambda kv: -kv[1]),
        'years': dict(sorted(years.items())),
        'latest': [[r[0], r[1], r[2], r[5], r[6], r[7], 1 if r[10] else 0, r[12], shard_of(r[0])] for r in latest],
    }
    json.dump(mf, open(os.path.join(BK, 'manifest.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(json.dumps({'before': before, 'after': len(recs), 'added': len(recs) - before,
                      'shards': len(shards), 'withPdf': with_pdf, 'providers': len(prov)}, ensure_ascii=False))

    # سجل جانبي لتاريخ الإضافة (id -> تاريخ) للسجلات الجديدة فقط
    try:
        import datetime as _dt
        led_p = os.path.join(BK, '..', 'added-ledger.json')
        led = json.load(open(led_p, encoding='utf-8')) if os.path.exists(led_p) else {}
        today = _dt.date.today().isoformat()
        for k in recs:
            if k not in led:
                led[k] = today
        json.dump(led, open(led_p, 'w', encoding='utf-8'), ensure_ascii=False)
    except Exception as e:
        print('ledger skip:', e)

    # خطوة إلزامية: إعادة بناء خريطة المعرّفات (id -> shard:index) بعد كتابة الشرائح.
    # صفحة الكتاب بتدوّر على السجل من الخريطة دي؛ لو الخريطة قديمة بتفتح كتاب تاني.
    rebuild_idmap(recs, shards)


def rebuild_idmap(recs, shards):
    """يكتب data/books/idmap.json من الشرائح ويكسر loudly لو مش مطابقة."""
    import glob as _glob
    md = os.path.join(BK, 'meta')
    m = {}
    for f in sorted(_glob.glob(os.path.join(md, '*.json*'))):
        sh = os.path.basename(f).split('.')[0]
        raw = open(f, 'rb').read()
        if raw[:2] == b'\x1f\x8b':
            raw = gzip.decompress(raw)
        for i, r in enumerate(json.loads(raw)):
            if r and r[0]:
                m[str(r[0])] = sh + ':' + str(i)
    # تحقّق: كل معرّف في المخزن له مدخل، وكل مدخل بيشاور على نفس المعرّف
    missing = [k for k in recs if k not in m]
    wrong = []
    cache = {}
    for k, ref in m.items():
        sh, idx = ref.split(':')
        if sh not in cache:
            raw = open(os.path.join(md, sh + '.json'), 'rb').read() if os.path.exists(os.path.join(md, sh + '.json')) else gzip.decompress(open(os.path.join(md, sh + '.json.gz'), 'rb').read())
            cache[sh] = json.loads(raw)
        rows = cache[sh]
        if not (0 <= int(idx) < len(rows)) or str(rows[int(idx)][0]) != k:
            wrong.append(k)
            if len(wrong) > 5:
                break
    if missing or wrong:
        raise SystemExit('IDMAP MISMATCH: missing=%d wrong=%d (مثال: %s)' % (len(missing), len(wrong), (missing[:3] + wrong[:3])))
    gz = os.path.join(BK, 'idmap.json.gz')
    if os.path.exists(gz):
        os.remove(gz)
    with open(os.path.join(BK, 'idmap.json'), 'w', encoding='utf-8') as fh:
        fh.write(json.dumps(m, separators=(',', ':')))
    print('books idmap rebuilt: %d ids (verified)' % len(m), flush=True)


if __name__ == '__main__':
    main()
