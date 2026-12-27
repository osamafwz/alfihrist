#!/usr/bin/env python3
"""حذف سجلات الرسائل المحظورة من data/master/theses.json.gz بذاكرة صغيرة.

الملف كائن JSON واحد {"meta":{...},"records":[...]} — تحليل كامل بياخد ~2 جيجا رام،
فبنقرا الملف كتيّار ونفصل السجلات بحساب الأقواس، ونكتب الناتج كتيّار.
"""
import codecs, gzip, json, os, re, shutil, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'build'))
import blocklist

PATH = os.path.join(ROOT, 'data', 'master', 'theses.json.gz')
DRY = '--dry' in sys.argv
BL = blocklist.load()
RAW = json.load(open(os.path.join(ROOT, 'data', 'blocklist.json'), encoding='utf-8'))
TITLES = {re.sub(r'\s+', ' ', t).strip() for t in (RAW.get('titles') or {}).get('theses', [])}
IDS = BL['ids_by_family'].get('theses', set())
URLS = BL['urls']
WS = re.compile(r'\s+')


def blocked(r):
    if str(r.get('id') or '') in IDS:
        return 'id'
    if blocklist.blocked_host(*[r.get(k) for k in ('pdf', 'url', 'handle', 'source_name', 'source')]):
        return 'host'
    for k in ('title', 'title_ar', 'author', 'supervisor', 'university', 'pdf', 'url'):
        v = r.get(k)
        if not v:
            continue
        v = str(v)
        if BL['re'] and BL['re'].search(v):
            return 'name'
        if v.strip() in URLS:
            return 'url'
    for k in ('title', 'title_ar'):
        if WS.sub(' ', str(r.get(k) or '')).strip() in TITLES:
            return 'title'
    return ''


def main():
    st = time.time()
    raw = gzip.open(PATH, 'rb')
    dec = codecs.getincrementaldecoder('utf-8')('surrogateescape')
    inp = None
    buf = ''
    while '"records"' not in buf:
        b = raw.read(1 << 20)
        c = dec.decode(b, not b)
        if not b:
            raise SystemExit('records not found')
        buf += c
    idx = buf.index('"records"')
    head = buf[:idx]
    rest = buf[idx + len('"records"'):]
    lb = rest.index('[')
    head = head + '"records":['
    rest = rest[lb + 1:]

    tmp = PATH + '.tmp'
    out = None if DRY else gzip.open(tmp, 'wt', encoding='utf-8', errors='surrogateescape')
    removed = []
    kept = 0
    first = True
    depth = 0
    instr = False
    esc = False
    cur = []

    def flush(obj):
        nonlocal first, kept
        try:
            r = json.loads(obj)
        except Exception:
            return
        why = blocked(r)
        if why:
            removed.append([r.get('id'), why])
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
        shutil.copy2(PATH, PATH + '.bak-theses-' + time.strftime('%Y%m%d-%H%M%S'))
        os.replace(tmp, PATH)
        # حدّث العدّاد في meta
        d_head = {}
        print(json.dumps({'kind': 'theses', 'removed': len(removed), 'kept': kept,
                          'secs': round(time.time() - st, 1),
                          'sample': removed[:6]}, ensure_ascii=False))
    else:
        print(json.dumps({'kind': 'theses', 'dry': True, 'removed': len(removed), 'kept': kept,
                          'sample': removed[:6]}, ensure_ascii=False))


main()
