#!/usr/bin/env python3
"""دمج دفعة «الرسائل الكاملة» (AUC + معهد التخطيط + شمعة + بنها آداب + هندسة القاهرة) في الماستر.

- مطابقة أولى برابط صفحة السجل، وثانية بالعنوان المطبَّع + الجامعة.
- الموجود: يتحدّث download/pages/url لو ناقصة.
- الجديد: يُضاف بمخطّط الرسائل، مع source و pages و download.
"""
import sys, csv, gzip, json, os, re

AR = re.compile(r'[\u0600-\u06FF]')
MASTER = 'data/master/theses.json.gz'

def norm(s):
    s = str(s or '').strip()
    s = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', s)
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    s = re.sub(r'[^\w\u0600-\u06FF]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip().lower()

def slug(s):
    s = re.sub(r'[^a-z0-9]+', '-', str(s or '').lower())
    return re.sub(r'-+', '-', s).strip('-')[:40]

def topic_of(college):
    s = norm(college)
    rules = [('law', ['حقوق', 'قانون']), ('medicine', ['طب', 'صيدل', 'صحه', 'تمريض']),
             ('engineering', ['هندس', 'معمار']), ('business', ['تجاره', 'اقتصاد', 'اداره']),
             ('education', ['تربيه']), ('literature', ['اداب', 'لغه', 'ترجمه']),
             ('science', ['علوم', 'رياضيات', 'فيزياء', 'كيمياء', 'احياء']),
             ('computing', ['حاسبات', 'حاسوب', 'معلومات']), ('social', ['اعلام', 'اجتماع', 'سياسه'])]
    for k, kws in rules:
        if any(norm(x) in s for x in kws):
            return k
    return 'other'

from record_types import classify

def load_new():
    recs = []
    # 1) CSV اللينكات الكاملة
    p = '/downloads/full_thesis_links-81d154ab.csv'
    import os as _os
    for i, r in enumerate(csv.DictReader(open(p, encoding='utf-8-sig'))) if _os.path.exists(p) else []:
        title = (r.get('العنوان') or '').strip()
        pdf = (r.get('لينك الملف الكامل') or '').strip()
        url = (r.get('صفحة السجل') or '').strip()
        if not title or not pdf.startswith('http'):
            continue
        uni = (r.get('الجامعة') or '').strip()
        src = (r.get('المصدر') or '').strip()
        deg_raw = (r.get('نوع الدرجة') or '').strip()
        deg = 'phd' if 'دكتور' in deg_raw else ('ma' if 'ماجستير' in deg_raw else '')
        yr = (r.get('السنة') or '').strip()
        pages = (r.get('عدد الصفحات') or '').strip()
        m = re.search(r'/(?:retro_)?etds/(\d+)', url)
        if m:
            rid = 'auce-' + m.group(1)
        elif 'shamaa' in url:
            m2 = re.search(r'ID=(\d+)', url)
            rid = 'shamaa-full-' + (m2.group(1) if m2 else str(i))
        elif 'planning' in url or 'inp' in url.lower():
            rid = 'plan-' + (url.rstrip('/').split('/')[-1] or str(i))
        else:
            rid = slug(src)[:12] + '-' + str(i)
        recs.append({
            'id': rid, 'title': title, 'title_en': '', 'author': (r.get('الباحث') or '').strip(),
            'supervisors': [], 'year': int(yr) if yr.isdigit() else None, 'degree': deg,
            'language': 'ar' if AR.search(title) else 'en', 'university': uni, 'country': 'مصر',
            'college': (r.get('الكلية/الجهة') or '').strip(), 'subjects': [],
            'url': url, 'download': pdf, 'format': 'application/pdf',
            'size_kb': 0, 'source': ('auc-full' if m else ('shamaa-full' if 'shamaa' in url else 'plan-full')),
            'topic': topic_of((r.get('الكلية/الجهة') or '')),
            'pages': pages,
        })
    # 1ب) جامعة فاروس
    pua = '/downloads/pua_theses_index-28d22fe1.csv'
    if _os.path.exists(pua):
        for i, r in enumerate(csv.DictReader(open(pua, encoding='utf-8-sig'))):
            title = (r.get('العنوان') or '').strip() or (r.get('العنوان_بالعربي') or '').strip()
            pdf = (r.get('pdf_url') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            deg_raw = (r.get('الدرجة') or '').strip().lower()
            deg = 'phd' if 'ph' in deg_raw else ('ma' if 'm' in deg_raw else '')
            yr = (r.get('السنة') or '').strip()
            recs.append({
                'id': 'pua-' + str(i + 1), 'title': title,
                'title_en': (r.get('العنوان') or '').strip() if AR.search((r.get('العنوان_بالعربي') or '')) else '',
                'author': (r.get('المؤلف') or '').strip(), 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None, 'degree': deg,
                'language': 'ar' if AR.search((r.get('العنوان_بالعربي') or '') + title) else 'en',
                'university': (r.get('الجامعة') or 'جامعة فاروس بالإسكندرية').strip(), 'country': 'مصر',
                'college': (r.get('الكلية') or '').strip() + (' - ' + (r.get('القسم') or '').strip() if r.get('القسم') else ''),
                'subjects': [], 'url': (r.get('صفحة_المصدر') or '').strip(), 'download': pdf,
                'format': 'application/pdf', 'size_kb': int(int(r.get('bytes') or 0) / 1024),
                'source': 'pua', 'topic': topic_of((r.get('الكلية') or '') + ' ' + (r.get('القسم') or '')),
                'pages': '',
            })
    # 1ج) ماستر رسائل مصر الموحّد
    allp = '/downloads/all_theses_index-9b753527.csv'
    if _os.path.exists(allp):
        for i, r in enumerate(csv.DictReader(open(allp, encoding='utf-8-sig'))):
            title = (r.get('العنوان') or '').strip() or (r.get('العنوان_بالعربي') or '').strip()
            pdf = (r.get('pdf_url') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            deg_raw = (r.get('الدرجة') or '').strip().lower()
            deg = 'phd' if 'ph' in deg_raw else ('ma' if 'm' in deg_raw else '')
            yr = (r.get('السنة') or '').strip()
            uni = (r.get('الجامعة') or '').strip()
            recs.append({
                'id': 'eg-' + (r.get('hash') or str(i + 1))[:16], 'title': title,
                'title_en': '', 'author': (r.get('المؤلف') or '').strip(), 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None, 'degree': deg,
                'language': 'ar' if AR.search((r.get('العنوان_بالعربي') or '') + title) else 'en',
                'university': uni, 'country': 'مصر',
                'college': (r.get('الكلية') or '').strip() + (' - ' + (r.get('القسم') or '').strip() if r.get('القسم') else ''),
                'subjects': [], 'url': '', 'download': pdf, 'format': 'application/pdf',
                'size_kb': int(int(r.get('bytes') or 0) / 1024),
                'source': 'eg-master', 'topic': topic_of((r.get('الكلية') or '') + ' ' + (r.get('القسم') or '')),
                'pages': (r.get('الصفحات') or '').strip(),
            })
    # 1د) دفعات عين شمس asu_1..asu_15 (JSON من وكيل الحصاد)
    import glob as _glob
    for ai, apath in enumerate(sorted(_glob.glob('/downloads/asu_master*.json')) or sorted(_glob.glob('/downloads/asu_[0-9]*.json'))):
        try:
            adata = json.load(open(apath, encoding='utf-8'))
        except Exception:
            continue
        if isinstance(adata, dict):
            adata = adata.get('records') or adata.get('items') or []
        if not isinstance(adata, list):
            continue
        for i, d in enumerate(adata):
            if not isinstance(d, dict):
                continue
            pdf = (d.get('pdf') or '').strip()
            title = (d.get('title') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            pub = (d.get('publisher') or '').strip()
            uni = pub.split('—')[0].strip() if '—' in pub else (pub or 'جامعة عين شمس')
            yr = str(d.get('year') or '')
            recs.append({
                'id': 'asu-' + _os.path.basename(apath).split('-')[-1].split('.')[0] + '-' + str(i + 1),
                'title': title, 'title_en': d.get('title_en') or '',
                'author': d.get('author') or '', 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None,
                'degree': ('phd' if 'ph' in str(d.get('degree') or '').lower() else
                           ('ma' if d.get('degree') else '')),
                'language': 'ar' if AR.search(title) else 'en',
                'university': uni, 'country': 'مصر', 'college': d.get('dept') or '',
                'subjects': [], 'url': d.get('record_url') or '',
                'download': pdf, 'format': 'application/pdf', 'size_kb': 0, 'source': 'asu',
                'topic': topic_of(d.get('dept') or ''),
                'pages': str(d.get('pages') or ''),
                'file_type': d.get('file_type') or 'preview_15_pages',
                'file_type_ar': d.get('file_type_ar') or 'معاينة ١٥ صفحة',
            })
    # 1هـ) الماستر النهائي للرسائل المصرية بعد فحص عدد الصفحات (file_type)
    import glob as _g2
    for mpath in sorted(_g2.glob('/downloads/all_theses_master*.json') + _g2.glob('/downloads/aub_master*.json')):
        try:
            mdata = json.load(open(mpath, encoding='utf-8'))
        except Exception:
            continue
        if isinstance(mdata, dict):
            mdata = mdata.get('records') or []
        if not isinstance(mdata, list):
            continue
        for i, d in enumerate(mdata):
            if not isinstance(d, dict):
                continue
            title = (d.get('title') or '').strip()
            pdf = (d.get('pdf') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            pub = (d.get('publisher') or '').strip()
            yr = str(d.get('year') or '')
            recs.append({
                'id': 'egm-' + _os.path.basename(mpath).split('-')[-1].split('.')[0] + '-' + str(i + 1),
                'title': title, 'title_en': d.get('title_en') or '',
                'author': d.get('author') or '', 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None,
                'degree': ('phd' if 'دكتور' in str(d.get('degree') or '') or 'ph' in str(d.get('degree') or '').lower() else
                           ('ma' if d.get('degree') else '')),
                'language': d.get('language') or ('ar' if AR.search(title) else 'en'),
                'university': pub, 'country': 'مصر', 'college': d.get('dept') or '',
                'subjects': [], 'url': d.get('record_url') or '',
                'download': pdf, 'format': 'application/pdf', 'size_kb': 0,
                'source': d.get('source') or 'merged',
                'topic': topic_of(d.get('dept') or ''),
                'pages': str(d.get('pages') or ''),
                'file_type': d.get('file_type') or '',
                'abstract': d.get('abstract') or '',
            })
    # 1و) فهرس مكتبة كلية الحقوق — جامعة القاهرة (العارض محمي: اللينك = صفحة السجل)
    import glob as _g3
    for lpath in sorted(_g3.glob('/downloads/law_cu_theses*.csv')):
        try:
            lrows = list(csv.DictReader(open(lpath, encoding='utf-8-sig')))
        except Exception:
            continue
        for i, r in enumerate(lrows):
            title = (r.get('العنوان') or '').strip()
            rec_url = (r.get('صفحة السجل (اللينك الرسمي)') or '').strip()
            if not title or not rec_url.startswith('http'):
                continue
            yr = (r.get('السنة') or '').strip()
            deg_raw = (r.get('الدرجة') or '')
            recs.append({
                'id': 'lawcu-' + str(i + 1), 'title': title, 'title_en': '',
                'author': (r.get('الباحث') or '').strip(), 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None,
                'degree': ('phd' if 'دكتور' in deg_raw else ('ma' if 'ماجستير' in deg_raw else '')),
                'language': 'ar', 'university': (r.get('الجامعة') or 'جامعة القاهرة').strip(),
                'country': 'مصر',
                'college': ((r.get('الكلية') or '') + ' - ' + (r.get('القسم') or '')).strip(' -'),
                'subjects': [], 'url': rec_url, 'download': rec_url,
                'format': 'text/html', 'size_kb': 0, 'source': 'lawcu',
                'topic': topic_of(r.get('القسم') or ''), 'pages': '',
                'file_type': 'protected_viewer',
            })
    # 1ز) رسائل أجنبية عن العالم العربي (PDF كامل متحقق)
    import glob as _g4
    for fpath in sorted(_g4.glob('/downloads/theses_verified_batch*.csv')):
        try:
            frows = list(csv.DictReader(open(fpath, encoding='utf-8-sig')))
        except Exception:
            continue
        for i, r in enumerate(frows):
            title = (r.get('العنوان') or '').strip()
            pdf = (r.get('رابط PDF الكامل') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            yr = (r.get('السنة') or '').strip()
            deg_raw = (r.get('الدرجة') or '')
            recs.append({
                'id': 'for-' + _os.path.basename(fpath).split('-')[-1].split('.')[0] + '-' + str(i + 1),
                'title': title, 'title_en': r.get('العنوان بالإنجليزية') or '',
                'author': (r.get('المؤلف') or '').strip(), 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None,
                'degree': ('phd' if 'دكتور' in deg_raw or 'ph' in deg_raw.lower() else ('ma' if deg_raw else '')),
                'language': r.get('اللغة') or 'en',
                'university': (r.get('الجامعة') or '').strip(),
                'country': (r.get('بلد الجامعة') or '').strip(),
                'college': (r.get('التخصص') or '').strip(), 'subjects': [],
                'url': (r.get('صفحة السجل') or '').strip(), 'download': pdf,
                'format': 'application/pdf', 'size_kb': 0, 'source': 'foreign',
                'topic': topic_of(r.get('التخصص') or ''),
                'pages': (r.get('عدد الصفحات') or '').strip(),
                'file_type': 'full',
            })
    # 1ح) AUC — ملفات PDF كاملة متحققة (بقية السجلات صور، مش PDF)
    import glob as _g5
    for apath in sorted(_g5.glob('/downloads/auc_full_pdfs*.csv')):
        try:
            arows = list(csv.DictReader(open(apath, encoding='utf-8-sig')))
        except Exception:
            continue
        for i, r in enumerate(arows):
            title = (r.get('title') or '').strip()
            pdf = (r.get('url') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            if (r.get('verdict') or '').strip() and (r.get('verdict') or '').strip().lower() not in ('pdf', 'full', 'ok'):
                continue
            yr = (r.get('date') or '')[:4]
            recs.append({
                'id': 'auc-' + _os.path.basename(apath).split('-')[-1].split('.')[0] + '-' + str(i + 1),
                'title': title, 'title_en': title, 'author': '', 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None, 'degree': '',
                'language': 'ar' if AR.search(title) else 'en',
                'university': 'الجامعة الأمريكية بالقاهرة', 'country': 'مصر',
                'college': (r.get('collection') or '').strip(), 'subjects': [],
                'url': pdf, 'download': pdf, 'format': 'application/pdf', 'size_kb': 0,
                'source': 'auc-full', 'topic': topic_of(r.get('collection') or ''),
                'record_type': classify(r.get('collection') or '', title), 'collection': (r.get('collection') or '').strip(),
                'pages': (r.get('pages') or '').strip(), 'file_type': 'full',
            })
    # 1ط) AUC — سجلات صور (مش PDF كامل، الزائر يفتح من المصدر)
    import glob as _g6
    for ipath in sorted(_g6.glob('/downloads/auc_image_pages*.csv')):
        try:
            irows = list(csv.DictReader(open(ipath, encoding='utf-8-sig')))
        except Exception:
            continue
        for i, r in enumerate(irows):
            title = (r.get('title') or '').strip()
            src_url = (r.get('item_url') or r.get('url') or r.get('record_url') or '').strip()
            if not title or not src_url.startswith('http'):
                continue
            yr = (r.get('date') or '')[:4]
            recs.append({
                'id': 'aucimg-' + _os.path.basename(ipath).split('-')[-1].split('.')[0] + '-' + str(i + 1),
                'title': title, 'title_en': title, 'author': '', 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None, 'degree': '',
                'language': 'ar' if AR.search(title) else 'en',
                'university': 'الجامعة الأمريكية بالقاهرة', 'country': 'مصر',
                'college': (r.get('collection') or '').strip(), 'subjects': [],
                'url': src_url, 'download': src_url, 'format': 'text/html', 'size_kb': 0,
                'source': 'auc-images', 'topic': topic_of(r.get('collection') or ''),
                'record_type': classify(r.get('collection') or '', title), 'collection': (r.get('collection') or '').strip(),
                'pages': (r.get('pages') or '').strip(), 'file_type': 'image_pages',
            })
    # 1هـ) ماسترز الرسائل المحصودة (asu / مصر / AUB / النجاح / تلمسان) مع file_type
    import glob as _g2
    for mpath in sorted(_g2.glob('/downloads/asu_master*.json') + _g2.glob('/downloads/all_theses_master*.json')
                        + _g2.glob('/downloads/aub_master*.json') + _g2.glob('/downloads/najah_master*.json')
                        + _g2.glob('/downloads/tlemcen_master*.json') + _g2.glob('/downloads/setif_master*.json') + _g2.glob('/downloads/annaba_master*.json') + _g2.glob('/downloads/batna_master*.json') + _g2.glob('/downloads/constantine_master*.json') + _g2.glob('/downloads/tiaret_harvest*.json') + _g2.glob('/downloads/ummto_part*.json') + _g2.glob('/downloads/ummto_new_part*.json')):
        pass  # (كل الماسترز في بلوك واحد)
        try:
            mdata = json.load(open(mpath, encoding='utf-8'))
        except Exception:
            continue
        if isinstance(mdata, dict):
            mdata = mdata.get('records') or []
        if not isinstance(mdata, list):
            continue
        for i, d in enumerate(mdata):
            if not isinstance(d, dict):
                continue
            title = (d.get('title') or '').strip()
            pdf = (d.get('pdf') or d.get('pdf_url') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            pub = (d.get('publisher') or '').strip()
            yr = str(d.get('year') or '')
            recs.append({
                'id': 'mx-' + _os.path.basename(mpath).split('-')[-1].split('.')[0] + '-' + str(i + 1),
                'title': title, 'title_en': d.get('title_en') or '',
                'author': d.get('author') or '', 'supervisors': [],
                'year': int(yr) if yr.isdigit() else None,
                'degree': ('phd' if 'ph' in str(d.get('degree') or '').lower() else ('ma' if d.get('degree') else '')),
                'language': d.get('language') or ('ar' if AR.search(title) else 'en'),
                'university': pub, 'country': 'مصر', 'college': d.get('dept') or '',
                'subjects': [], 'url': d.get('record_url') or '',
                'download': pdf, 'format': 'application/pdf', 'size_kb': 0,
                'source': d.get('source') or _os.path.basename(mpath).split('_')[0],
                'topic': topic_of(d.get('dept') or ''),
                'pages': str(d.get('pages') or ''),
                'file_type': d.get('file_type') or '',
                'abstract': d.get('abstract') or '',
            })
    # 2) JSON بنها وهندسة القاهرة
    for path, pref in (('/downloads/benha_fart_1-a3b28165.json', 'benha-fart'),
                       ('/downloads/eece_new_1-a149f1a6.json', 'eece'),
                       ('/downloads/benha_staff_1-5ed5b112.json', 'benha-staff'),
                       ('/downloads/benha_staff_2-682f7118.json', 'benha-staff')):
        data = json.load(open(path, encoding='utf-8'))
        for i, d in enumerate(data):
            pdf = (d.get('pdf') or '').strip()
            title = (d.get('title') or '').strip()
            if not title or not pdf.startswith('http'):
                continue
            pub = (d.get('publisher') or '').strip()
            uni = pub.split('—')[0].strip() if '—' in pub else pub
            recs.append({
                'id': f'{pref}-{i+1}', 'title': title, 'title_en': d.get('title_en') or '',
                'author': d.get('author') or '', 'supervisors': d.get('advisor') or [],
                'year': int(d['year']) if str(d.get('year') or '').isdigit() else None,
                'degree': ('phd' if 'ph' in str(d.get('degree') or '').lower() else
                           ('ma' if d.get('degree') else '')),
                'language': d.get('language') or ('ar' if AR.search(title) else 'en'),
                'university': uni, 'country': 'مصر', 'college': d.get('dept') or '',
                'subjects': d.get('subjects') or [], 'url': d.get('record_url') or '',
                'download': pdf, 'format': 'application/pdf', 'size_kb': 0, 'source': pref,
                'topic': topic_of(d.get('dept') or ''),
                'pages': str(d.get('pages') or ''),
            })
    return recs

def main():
    new = load_new()
    print('new records', len(new), flush=True)

    # pass 1: فهارس الموجود
    urls = {}
    titles = {}
    ids = set()
    dec = json.JSONDecoder()
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        buf = f.read(1 << 22)
        i = buf.index('[', buf.index('"records"'))
        pos = i + 1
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
                    break
                buf = buf[pos:] + c; pos = 0; continue
            pos = end
            rid = obj.get('id') or ''
            ids.add(rid)
            u = norm(obj.get('url') or '')
            if u:
                urls.setdefault(u, rid)
            t = norm(obj.get('title') or '')
            if t:
                titles.setdefault(t + '|' + norm(obj.get('university') or ''), rid)
    print('existing ids', len(ids), 'urls', len(urls), flush=True)

    matched = 0
    fresh = []
    for r in new:
        u = norm(r.get('url') or '')
        t = norm(r.get('title') or '') + '|' + norm(r.get('university') or '')
        if u and u in urls:
            r['_match'] = urls[u]; matched += 1
        elif t in titles:
            r['_match'] = titles[t]; matched += 1
        elif r['id'] in ids:
            r['_match'] = r['id']; matched += 1
        else:
            fresh.append(r)
    print('matched', matched, 'fresh', len(fresh), flush=True)

    # pass 2: كتابة الماستر المحدّث
    tmp = MASTER + '.tmp'
    jl = MASTER + '.jsonl'
    upd = {r['_match']: r for r in new if r.get('_match')}
    updated = 0
    total = 0
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f, open(jl, 'w', encoding='utf-8') as w:
        buf = f.read(1 << 22)
        i = buf.index('[', buf.index('"records"'))
        buf = buf[i + 1:]
        pos = 0
        first = True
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
                    break
                buf = buf[pos:] + c; pos = 0; continue
            pos = end
            rid = obj.get('id') or ''
            if rid in upd:
                r = upd[rid]
                if not (obj.get('download') or '').strip():
                    obj['download'] = r['download']
                    obj['format'] = 'application/pdf'
                if not (obj.get('url') or '').strip() and r.get('url'):
                    obj['url'] = r['url']
                if r.get('pages') and not (obj.get('pages') or '').strip():
                    obj['pages'] = r['pages']
                # تصنيف الملف (full / preview_15_pages / abstract) لازم ينتقل للموجود كمان
                if r.get('file_type'):
                    obj['file_type'] = r['file_type']
                if r.get('file_type_ar'):
                    obj['file_type_ar'] = r['file_type_ar']
                if r.get('abstract') and not (obj.get('abstract') or '').strip():
                    obj['abstract'] = r['abstract']
                if not obj.get('year') and r.get('year'):
                    obj['year'] = r['year']
                if not (obj.get('degree') or '').strip() and r.get('degree'):
                    obj['degree'] = r['degree']
                updated += 1
            total += 1
            w.write(json.dumps(obj, ensure_ascii=False) + '\n')
        for r in fresh:
            r = {k: v for k, v in r.items() if not k.startswith('_')}
            w.write(json.dumps(r, ensure_ascii=False) + '\n')
            total += 1
    import datetime
    with open(jl, encoding='utf-8') as f, gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as w:
        w.write('{"meta":{"generated":"%s","count":%d},"records":[' % (datetime.date.today().isoformat(), total))
        first = True
        for line in f:
            line = line.strip()
            if not line:
                continue
            w.write((', ' if not first else '') + line)
            first = False
        w.write(']}')
    os.replace(tmp, MASTER)
    os.remove(jl)
    print('master records', total, 'updated', updated, 'added', len(fresh), flush=True)

if __name__ == '__main__':
    main()
