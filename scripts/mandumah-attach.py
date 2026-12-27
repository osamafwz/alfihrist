#!/usr/bin/env python3
"""تثبيت ملفات PDF متحققة على سجلات بنك المعرفة الموجودة في الماستر (بالمعرّف).

الاستخدام: python3 scripts/mandumah-attach.py <csv> [master]
- يعدّل السجل الموجود فقط، ولا يضيف سجلات جديدة.
- لا يمس أي حقل تاني.
- يطبع تقرير: المطابق، غير المطابق، وعدد اللي بقى عنده ملف.
"""
import sys, csv, gzip, json, os, shutil

def main(csv_path, master='data/master/theses.json.gz'):
    rows = list(csv.DictReader(open(csv_path, encoding='utf-8-sig')))
    want = {}
    for r in rows:
        mid = (r.get('معرّف_سجل_المنظومة') or '').strip()
        url = (r.get('pdf_url') or '').strip()
        if not mid or not url:
            continue
        want['mandumah-' + mid] = {'download': url,
                                   'pages': (r.get('عدد_الصفحات') or '').strip(),
                                   'format': 'application/pdf'}
    print('csv_rows', len(rows), 'unique_ids', len(want))

    dec = json.JSONDecoder()
    hit = set()
    total = 0
    mandumah = 0
    mandumah_with_file = 0
    tmp = master + '.tmp'
    with gzip.open(master, 'rt', encoding='utf-8') as f, gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as w:
        buf = ''
        while '"records"' not in buf or '[' not in buf:
            c = f.read(1 << 20)
            if not c:
                raise SystemExit('head not found')
            buf += c
        i = buf.index('[', buf.index('"records"'))
        head = buf[:i + 1]
        buf = buf[i + 1:]
        w.write(head)
        first = True
        pos = 0
        while True:
            n = len(buf)
            while pos < n and buf[pos] in ', \n\r\t':
                pos += 1
            if pos >= n or buf[pos] == ']':
                c = f.read(1 << 22)
                if not c:
                    break
                buf = buf[pos:] + c; pos = 0; continue
            if buf[pos] != '{':
                c = f.read(1 << 22)
                if not c:
                    break
                buf = buf[pos:] + c; pos = 0; continue
            try:
                obj, end = dec.raw_decode(buf, pos)
            except ValueError:
                c = f.read(1 << 22)
                if not c:
                    raise SystemExit('truncated element')
                buf = buf[pos:] + c; pos = 0; continue
            pos = end
            total += 1
            rid = obj.get('id') or ''
            if obj.get('source') == 'mandumah':
                mandumah += 1
                if rid in want:
                    obj['download'] = want[rid]['download']
                    obj['format'] = 'application/pdf'
                    if want[rid]['pages']:
                        obj['pages'] = want[rid]['pages']
                    obj.pop('link_only', None)
                    hit.add(rid)
                if (obj.get('download') or '').strip():
                    mandumah_with_file += 1
            w.write(('' if first else ',') + json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
            first = False
        w.write(']}')
    shutil.move(tmp, master)
    print(json.dumps({'master_total': total, 'mandumah_records': mandumah,
                      'attached': len(hit), 'csv_ids_missing_from_master': sorted(set(want) - hit),
                      'mandumah_with_file_after': mandumah_with_file}, ensure_ascii=False))

if __name__ == '__main__':
    main(*sys.argv[1:])
