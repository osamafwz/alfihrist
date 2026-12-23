#!/usr/bin/env python3
"""مكتب البراءات المصري (egypo.gov.eg) — استخراج سجل براءة كامل.

المسار المكتشف:
  http://www.egypo.gov.eg/Search/Patent.aspx?FILE_SEQ=EG&FILE_TYP=P&FILE_NBR=<تسلسل>&FILE_SER=<سنة>
  http://www.egypo.gov.eg/Patent.aspx?id=<رقم داخلي>&lang=ar|en

السجل فيه: رقم الطلب، العنوان عربي/لاتيني، نوع الطلب، تاريخ الإيداع،
تاريخ البراءة، رقم البراءة، الوصف عربي/لاتيني.

مطابقة مع بياناتنا: رقم البراءة 025953  ->  EG25953A  (موجود فعلًا في data/patents).
"""
import re, sys, json, gzip

AR_FIELDS = ['رقم الطلب', 'العنوان عربي', 'العنوان لاتيني', 'نوع الطلب', 'تاريخ الإيداع',
             'الرقم الدولي', 'تاريخ البراءة', 'رقم البراءة', 'الوصف عربي', 'الوصف لاتيني',
             'اسم المالك', 'عنوان المالك', 'التصنيف']
EN_FIELDS = {'Application No': 'رقم الطلب', 'Filing Date': 'تاريخ الإيداع',
             'Patent No': 'رقم البراءة', 'Patent Title': 'العنوان لاتيني',
             'Patent Abstract': 'الوصف لاتيني', 'Country': 'البلد',
             'Patent Classification': 'التصنيف', 'Owner Name': 'اسم المالك',
             'Owner Address': 'عنوان المالك'}

ROW = re.compile(r'^\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|\s*$')


def parse(md):
    rec = {}
    for line in md.splitlines():
        m = ROW.match(line)
        if not m:
            continue
        k, v = m.group(1), m.group(2)
        if k in ('---', '') or set(k) <= {'-'}:
            continue
        k = EN_FIELDS.get(k, k)
        if k in AR_FIELDS or k == 'البلد':
            rec[k] = v.strip()
    return rec


def google_id(patent_no):
    """رقم البراءة المصري -> معرّف Google Patents."""
    n = re.sub(r'\D', '', str(patent_no or ''))
    if not n:
        return None
    return 'EG%dA' % int(n)


def app_key(app_no):
    """EG/P/2014/1047 -> (2014, 1047)"""
    m = re.search(r'(\d{4})\s*/\s*(\d+)', str(app_no or ''))
    return (int(m.group(1)), int(m.group(2))) if m else (None, None)


if __name__ == '__main__':
    data = json.load(open(sys.argv[1], encoding='utf-8'))
    ids = set()
    try:
        ids = set(json.load(gzip.open('data/patents/idmap.json.gz', 'rt', encoding='utf-8')))
    except Exception:
        pass
    for item in data:
        if item.get('error'):
            continue
        rec = parse(item.get('text') or '')
        if not rec:
            continue
        gid = google_id(rec.get('رقم البراءة'))
        print(json.dumps({'url': item['url'], 'rec': rec, 'google_id': gid,
                          'in_our_data': gid in ids if ids else None,
                          'app_key': app_key(rec.get('رقم الطلب'))}, ensure_ascii=False, indent=1)[:1400])
