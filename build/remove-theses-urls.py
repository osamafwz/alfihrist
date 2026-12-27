#!/usr/bin/env python3
"""يحذف سجلات رسائل بالـurl — نسخة مبنية على نفس محرّك blocklist-theses.py.

الاستخدام: python3 build/remove-theses-urls.py urls.json [--dry]
"""
import codecs, gzip, json, os, shutil, sys, time

ROOT = '/downloads/alfihrist2'
PATH = os.path.join(ROOT, 'data', 'master', 'theses.json.gz')
URLS = set(json.load(open(sys.argv[1], encoding='utf-8')))
DRY = '--dry' in sys.argv


def hit(rec):
    for k in ('pdf', 'url', 'pdf_url', 'link'):
        v = rec.get(k)
        if v and str(v).strip() in URLS:
            return True
    return False


def main():
    raw = gzip.open(PATH, 'rb')
    dec = codecs.getincrementaldecoder('utf-8')('surrogateescape')
    buf = ''
    while '"records"' not in buf:
        b = raw.read(1 << 20)
        if not b:
            raise SystemExit('records not found')
        buf += dec.decode(b, not b)
    idx = buf.index('"records"')
    head = buf[:idx] + '"records":['
    rest = buf[idx + len('"records"'):]
    rest = rest[rest.index('[') + 1:]

    tmp = PATH + '.tmp'
    out = None if DRY else gzip.open(tmp, 'wt', encoding='utf-8', errors='surrogateescape')
    removed, kept = [], 0
    first = True
    depth = 0
    instr = False
    esc = False
    cur = []

    def flush(obj):
        nonlocal first, kept
        try:
            rec = json.loads(obj)
        except Exception:
            rec = None
        if rec is not None and hit(rec):
            removed.append(rec.get('id'))
            return
        kept += 1
        if out:
            out.write(('' if first else ',') + obj)
        first = False

    def feed(chunk):
        nonlocal depth, instr, esc, cur
        for ch in chunk:
            if depth == 0:
                if ch == '{':
                    depth = 1
                    cur = ['{']
                continue
            cur.append(ch)
            if esc:
                esc = False
                continue
            if ch == '\\' and instr:
                esc = True
            elif ch == '"':
                instr = not instr
            elif not instr:
                if ch == '{':
                    depth += 1
                elif ch == '}':
                    depth -= 1
                    if depth == 0:
                        flush(''.join(cur))
                        cur = []

    if out:
        out.write(head)
    feed(rest)
    while True:
        b = raw.read(1 << 20)
        if not b:
            break
        feed(dec.decode(b, False))
    feed(dec.decode(b'', True))
    raw.close()
    if out:
        out.write(']}')
        out.close()
        shutil.copy2(PATH, PATH + '.bak-chapter-' + time.strftime('%Y%m%d-%H%M%S'))
        os.replace(tmp, PATH)
    print(json.dumps({'dry': DRY, 'removed': len(removed), 'kept': kept, 'ids': removed[:10]}, ensure_ascii=False))


main()
