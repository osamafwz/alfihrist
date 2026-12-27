#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""استبدال حقول سجلات الرسائل بالكامل من ملف تصحيح (بدل pdf_lo بس).

المدخل: JSONL، كل سطر {"id": "...", ...} وبأي مجموعة من الحقول:
  title · title_en · author · year · college · university · degree · language · topic
  url · download · handle · abstract · supervisors · subjects
السلوك:
  - يحدّث الحقول المذكورة بس، والباقي زي ما هو. مفيش إضافة سجلات ولا حذف.
  - يرفض: id مش موجود، title فاضي، سنة خارج 1900–2026، أو أي حقل مش معروف.
  - نسخة أمان قبل الكتابة: data/master/theses.json.gz.bak-fixrow
  - كتابة ذرّية (tmp ثم replace)، وبعدها لازم تشغّل `node build/prep.mjs` وبناء الصفحات.
الاستخدام: python3 build/theses/fix-row.py --file /downloads/auc_fix_0001.jsonl [--dry-run]
"""
import argparse, gzip, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MASTER = os.path.join(ROOT, 'data', 'master', 'theses.json.gz')
APPLIED = os.path.join(ROOT, 'data', 'fix-row-applied.json')
MARK = '"records":['
IDRE = re.compile(r'"id"\s*:\s*"((?:[^"\\]|\\.)*)"')

FIELDS = {'title', 'title_en', 'author', 'year', 'college', 'university', 'degree',
          'language', 'topic', 'url', 'download', 'handle', 'abstract', 'supervisors', 'subjects'}


def scan(fh, on_record):
    """يمشي على نصوص السجلات جوه مصفوفة records ويسلّم كل سجل كامل."""
    started = False
    depth = 0
    instr = False
    esc = False
    cur = []
    buf = ''
    while True:
        chunk = fh.read(1 << 20)
        if not chunk:
            break
        if not started:
            buf += chunk
            i = buf.find(MARK)
            if i < 0:
                continue
            started = True
            chunk = buf[i + len(MARK):]
            buf = ''
        for ch in chunk:
            if depth == 0:
                if ch == '{':
                    depth = 1
                    cur = ['{']
                continue
            cur.append(ch)
            if instr:
                if esc:
                    esc = False
                elif ch == '\\':
                    esc = True
                elif ch == '"':
                    instr = False
                continue
            if ch == '"':
                instr = True
            elif ch == '{':
                depth += 1
            elif ch == '}':
                depth -= 1
                if depth == 0:
                    on_record(''.join(cur))
                    cur = []
    if not started:
        raise SystemExit('records[] not found')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()

    try:
        applied = json.load(open(APPLIED, encoding='utf-8'))
    except Exception:
        applied = {}
    import hashlib
    fhash = hashlib.sha256(open(a.file, 'rb').read()).hexdigest()[:32]
    if fhash in applied and not a.dry_run:
        print('الملف ده اتعمل قبل كده (%s) — مفيش تكرار' % applied[fhash].get('at'))
        return 0

    fixes, bad = {}, []
    with open(a.file, encoding='utf-8') as f:
        for ln, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                o = json.loads(line)
            except Exception:
                bad.append((ln, 'json'))
                continue
            rid = str(o.get('id') or '').strip()
            if not rid:
                bad.append((ln, 'no_id'))
                continue
            patch = {}
            for k, v in o.items():
                if k == 'id':
                    continue
                if k not in FIELDS:
                    bad.append((ln, 'unknown_field:' + k))
                    patch = None
                    break
                if k == 'title' and not str(v or '').strip():
                    bad.append((ln, 'empty_title'))
                    patch = None
                    break
                if k == 'year':
                    y = str(v or '').strip()[:4]
                    if y and (not y.isdigit() or not (1900 <= int(y) <= 2026)):
                        bad.append((ln, 'bad_year:' + y))
                        patch = None
                        break
                    v = int(y) if y else 0
                patch[k] = v
            if patch is not None:
                fixes[rid] = patch

    print('corrections: %d · rejected: %d' % (len(fixes), len(bad)))
    for b in bad[:6]:
        print('  rejected', b)
    if not fixes:
        return 0

    import shutil
    if not a.dry_run:
        shutil.copy2(MASTER, MASTER + '.bak-fixrow')

    seen, updated, notfound = set(), 0, 0
    tmp = '/tmp/theses.fixrow.json.gz'
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        head = f.read(400)
    pre = head[:head.find(MARK) + len(MARK)]
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f, \
            gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=1) as o:
        o.write(pre)
        first = [True]

        def rec(text):
            nonlocal updated
            m = IDRE.search(text)
            rid = m.group(1) if m else ''
            if rid in fixes:
                seen.add(rid)
                r = json.loads(text)
                changed = False
                for k, v in fixes[rid].items():
                    if r.get(k) != v:
                        r[k] = v
                        changed = True
                if changed:
                    text = json.dumps(r, ensure_ascii=False, separators=(',', ':'))
                    updated += 1
            if not first[0]:
                o.write(',')
            o.write(text)
            first[0] = False

        scan(f, rec)
        o.write(']}')
    notfound = len(set(fixes) - seen)
    print('updated %d · not_found %d' % (updated, notfound))

    if a.dry_run:
        os.remove(tmp)
        print('dry-run: مفيش كتابة')
        return 0
    os.replace(tmp, MASTER)
    try:
        import time
        applied[fhash] = {'file': os.path.basename(a.file), 'at': time.strftime('%Y-%m-%dT%H:%M:%S'),
                          'updated': updated, 'not_found': notfound}
        json.dump(applied, open(APPLIED, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception as e:
        print('applied-log skip:', e)
    print('خلص. الخطوة الجاية: cp data/master/theses.json.gz data/theses.json.gz && node build/prep.mjs && node build/build.mjs --pages-only')
    return 0


if __name__ == '__main__':
    sys.exit(main())
