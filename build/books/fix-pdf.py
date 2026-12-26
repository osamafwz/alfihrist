#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""دمج ملفات تصحيح روابط PDF لكتب أرشيف الإنترنت (ia3-…) في المخزن والشرائح.

المدخل: JSONL كل سطر {"id": "ia3-…", "pdf": "https://archive.org/download/…"}
السلوك:
  - يتحقق من كل رابط: http(s)، أي %-escape مكتمل، وبعد فك الترميز UTF-8 سليم.
  - يحدّث pdf_lo (العنصر 10) للسجل المطابق فقط. مفيش إضافة سجلات ولا حذف.
  - يكتب master ثم يحدّث شرائح data/books/meta/<2hex>.json للسجلات المتأثرة بس.
  - نسخة أمان قبل أي كتابة: data/master/books/books.jsonl.gz.bak-fixpdf
  - يحدّث withPdf/count في manifest لو اتغيروا.
الاستخدام: python3 build/books/fix-pdf.py --file /downloads/fix1.jsonl [--dry-run]
"""
import argparse, gzip, hashlib, json, os, sys, urllib.parse, time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BK = os.path.join(ROOT, 'data', 'books')
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
META = os.path.join(BK, 'meta')
MANIFEST = os.path.join(BK, 'manifest.json')


def shard_of(i):
    return hashlib.md5(i.encode('utf-8')).hexdigest()[:2]


def url_ok(u):
    """رابط كامل وسليم: مفيش escape ناقص ولا UTF-8 مقطوع."""
    if not u or not u.startswith(('http://', 'https://')):
        return False, 'not_http'
    if any(c.isspace() for c in u):
        return False, 'space'
    # أي % لازم يتبعه رقمين hex
    i = 0
    while True:
        i = u.find('%', i)
        if i < 0:
            break
        h = u[i + 1:i + 3]
        if len(h) != 2 or any(c not in '0123456789ABCDEFabcdef' for c in h):
            return False, 'bad_escape'
        i += 3
    try:
        urllib.parse.unquote(u, errors='strict')
    except UnicodeDecodeError:
        return False, 'bad_utf8'
    if '/download/' in u:
        tail = u.split('/download/', 1)[1]
        if tail.count('/') < 1 or not tail.split('/', 1)[1].strip('/'):
            return False, 'no_filename'
    return True, ''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--handles', default='', help='ملف {handle,archive_id} لمطابقة إضافية')
    ap.add_argument('--sync-shards', action='store_true', help='يزامن شرائح الكتب مع الماستر للسجلات المطابقة')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--to-hi', action='store_true', help='يكتب الرابط المصحّح في العمود ١١ (pdf_hi) بدل ١٠')
    a = ap.parse_args()

    # منع دمج نفس الملف مرتين: بصمة الملف بتتسجّل بعد كل دمج ناجح
    APPLIED = os.path.join(BK, 'fix-pdf-applied.json')
    try:
        applied = json.load(open(APPLIED, encoding='utf-8'))
    except Exception:
        applied = {}
    raw_bytes = open(a.file, 'rb').read()
    fhash = hashlib.sha256(raw_bytes).hexdigest()[:32]
    if fhash in applied and not a.sync_shards:
        print('الملف ده اتعمل له دمج قبل كده (%s · %s) — مفيش تكرار'
              % (applied[fhash].get('file'), applied[fhash].get('at')))
        return 0

    fixes, by_archive, bad = {}, {}, []
    raw = open(a.file, encoding='utf-8').read()
    entries = []
    if raw.lstrip().startswith('['):
        try:
            entries = json.loads(raw)
        except Exception:
            print('الملف JSON غير سليم', file=sys.stderr)
            return 1
    else:
        for ln, line in enumerate(raw.splitlines(), 1):
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except Exception:
                bad.append((ln, 'json'))
    for o in entries:
        if not isinstance(o, dict):
            continue
        rid = str(o.get('id') or '').strip()
        arch = str(o.get('archive_id') or '').strip()
        pdf = str(o.get('pdf') or '').strip()
        if not pdf or not (rid or arch):
            bad.append(('-', 'empty'))
            continue
        ok, why = url_ok(pdf)
        if not ok:
            bad.append(('-', why + ' ' + pdf[:60]))
            continue
        if rid:
            fixes[rid] = pdf
        if arch:
            by_archive[arch] = pdf
    # خريطة handle → archive_id (اختياري)
    handle_map = {}
    if a.handles:
        try:
            hl = json.load(open(a.handles, encoding='utf-8'))
            for o in hl:
                h = str(o.get('handle') or '').strip().rstrip('/')
                ar = str(o.get('archive_id') or '').strip()
                if h and ar:
                    handle_map[h] = ar
                    handle_map[urllib.parse.unquote(h)] = ar
        except Exception as e:
            print('handles skip:', e)
    print('corrections loaded: %d by id · %d by archive_id · handles %d · rejected: %d'
          % (len(fixes), len(by_archive), len(handle_map), len(bad)))
    for b in bad[:5]:
        print('  rejected', b)

    if not fixes and not by_archive:
        print('مفيش تصحيحات صالحة — خروج')
        return 0

    if not os.path.exists(MASTER):
        print('الماستر مش موجود: ' + MASTER, file=sys.stderr)
        return 1
    if not a.dry_run:
        import shutil
        shutil.copy2(MASTER, MASTER + '.bak-fixpdf')

    tmp = MASTER + '.tmp'
    touched, updated, missing, same, hi_fixed = set(), 0, 0, 0, 0
    by_how = {}
    touched_new = {}
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f, \
            gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=1) as o:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            rid = str(r[0]) if isinstance(r, list) and r else ''
            new = None
            how = ''
            if rid in fixes:
                new, how = fixes[rid], 'id'
            else:
                items = []
                for _i in (10, 11):
                    u = r[_i] if len(r) > _i and isinstance(r[_i], str) else ''
                    if '/download/' in u:
                        items.append(u.split('/download/', 1)[1].split('/')[0])
                for it in items:
                    if it in by_archive:
                        new, how = by_archive[it], 'archive'
                        break
                if new is None and handle_map:
                    h = r[9] if len(r) > 9 and isinstance(r[9], str) else ''
                    tail = h.rstrip('/').split('/')[-1]
                    for cand in (tail, urllib.parse.unquote(tail)):
                        if cand in handle_map and handle_map[cand] in by_archive:
                            new, how = by_archive[handle_map[cand]], 'handle'
                            break
            if new is not None:
                touched.add(rid)
                touched_new[rid] = new
                by_how[how] = by_how.get(how, 0) + 1
                changed = False
                if a.to_hi:
                    if len(r) > 11 and r[11] != new:
                        r[11] = new
                        hi_fixed += 1
                        changed = True
                elif len(r) > 10 and r[10] != new:
                    r[10] = new
                    updated += 1
                    changed = True
                # pdf_hi كمان: لو كان مقطوع (أو مختلف ومش سليم) يتحدّث من نفس الرابط المتحقق
                if len(r) > 11 and isinstance(r[11], str) and r[11] and not url_ok(r[11])[0]:
                    r[11] = new
                    hi_fixed += 1
                    changed = True
                if changed:
                    o.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
                    continue
                same += 1
            o.write(line + '\n')
    missing = len(set(fixes) - touched)
    print('master: pdf_lo updated %d · pdf_hi updated %d · already_ok %d · id_not_found %d · matched_by %s'
          % (updated, hi_fixed, same, missing, by_how))

    if a.sync_shards:
        os.remove(tmp)
        # الماستر مصدر الحقيقة: نقرا منه ونكتب الشرائح للسجلات المطابقة
        touched_new = {}
        with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
            for line in f:
                r = json.loads(line)
                if not isinstance(r, list) or not r:
                    continue
                rid = str(r[0])
                new = None
                for _i in (10, 11):
                    u = r[_i] if len(r) > _i and isinstance(r[_i], str) else ''
                    if '/download/' in u:
                        it = u.split('/download/', 1)[1].split('/')[0]
                        if it in by_archive:
                            new = r[_i]
                            break
                if new is None and handle_map:
                    h = r[9] if len(r) > 9 and isinstance(r[9], str) else ''
                    tail = h.rstrip('/').split('/')[-1]
                    for cand in (tail, urllib.parse.unquote(tail)):
                        if cand in handle_map and handle_map[cand] in by_archive:
                            new = r[10] if len(r) > 10 and isinstance(r[10], str) and r[10] else by_archive[handle_map[cand]]
                            break
                if new:
                    touched_new[rid] = new
        touched = set(touched_new)
        shards = {}
        for rid in touched:
            shards.setdefault(shard_of(rid), []).append(rid)
        fixed = 0
        for shd, ids in shards.items():
            pp = os.path.join(META, shd + '.json')
            if not os.path.exists(pp):
                continue
            rows = json.load(open(pp, encoding='utf-8'))
            for r in rows:
                if isinstance(r, list) and r and r[0] in touched_new and len(r) > 10:
                    r[10] = touched_new[r[0]]
                    fixed += 1
            json.dump(rows, open(pp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        print('sync-shards: %d سجل في %d شظية' % (fixed, len(shards)))
        return 0

    if a.dry_run:
        os.remove(tmp)
        print('dry-run: مفيش كتابة')
        return 0
    os.replace(tmp, MASTER)

    # شرائح الكتب: نحدّث الشظايا المتأثرة بس
    shards = {}
    for rid in touched:
        shards.setdefault(shard_of(rid), []).append(rid)
    sh_fixed = 0
    for s, ids in shards.items():
        p = os.path.join(META, s + '.json')
        if not os.path.exists(p):
            continue
        rows = json.load(open(p, encoding='utf-8'))
        want = {i: touched_new[i] for i in ids if i in touched_new}
        for r in rows:
            if isinstance(r, list) and r and r[0] in want:
                nv = want[r[0]]
                if len(r) > 10:
                    r[10] = nv
                if len(r) > 11 and isinstance(r[11], str) and r[11] and not url_ok(r[11])[0]:
                    r[11] = nv
                sh_fixed += 1
        json.dump(rows, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('shards: %d ملف · %d سجل' % (len(shards), sh_fixed))

    # manifest: withPdf/count
    try:
        mf = json.load(open(MANIFEST, encoding='utf-8'))
        cnt = 0
        with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
            for line in f:
                r = json.loads(line)
                if len(r) > 11 and (r[10] or r[11]):
                    cnt += 1
        if mf.get('withPdf') != cnt:
            mf['withPdf'] = cnt
            json.dump(mf, open(MANIFEST, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
            print('manifest withPdf → %d' % cnt)
    except Exception as e:
        print('manifest skip:', e)

    try:
        applied[fhash] = {'file': os.path.basename(a.file), 'at': time.strftime('%Y-%m-%dT%H:%M:%S'),
                          'pdf_lo': updated, 'pdf_hi': hi_fixed}
        json.dump(applied, open(APPLIED, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception as e:
        print('applied-log skip:', e)
    print(json.dumps({'pdf_lo_updated': updated, 'pdf_hi_updated': hi_fixed,
                      'already_ok': same, 'id_not_found': missing,
                      'shards': len(shards)}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
