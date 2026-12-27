#!/usr/bin/env python3
"""دمج مخرجات وكلاء التعبئة في السجلات الأصلية وقت البناء.

المجلدات (ملك وكلاء تانيين — بنقراها بس ومابنكتبش فيها):
  data/authors/   → مؤلف الكتاب   (سجلات الكتب في data/books/books.jsonl.gz)
  data/classify/  → تصنيف الرسالة (سجلات الرسائل في data/theses.json.gz)
  data/abs/       → ملخص الرسالة  (الموقع بيقراها lazy عن طريق build.mjs — مش محتاجة دمج)

الصيغ المدعومة في كل ملف: JSONL سطر لكل سجل {"id": ..., ...} أو dict {id: {...}}
أو dict {id: "نص"} (زي data/abs). الملفات ممكن تكون .json أو .json.gz.

القاعدة: السجل الأصلي بيفوز. لو الوكيل عنده قيمة مختلفة عن قيمة موجودة،
بنحتفظ بالأصل وبنعدّ التعارض وبنطلعه في التقرير.
"""
import gzip, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOKS = os.path.join(ROOT, 'data', 'books', 'books.jsonl.gz')
THESES = os.path.join(ROOT, 'data', 'theses.json.gz')
AUTHORS = os.path.join(ROOT, 'data', 'authors')
CLASSIFY = os.path.join(ROOT, 'data', 'classify')
SUBJECTS = os.path.join(ROOT, 'data', 'subjects')

# حقول الكتاب في السجل الموضعي (FIELDS في assets/js/bookdata.js)
BOOK_AUTHOR = 2
BOOK_SUBJECT = 8
# قيم مش أسماء مؤلفين — بتتحسب فراغ عشان قيمة الوكيل تاخد مكانها
PLACEHOLDER = {'مجهول', 'مجموعة من المؤلفين', 'غير معروف', 'مؤلف مجهول', ''}
# حقول الرسالة اللي ممكن الوكيل يملّيها
THESIS_FIELDS = ('topic', 'college', 'subjects', 'language', 'degree', 'year', 'title_en')


def read_dir(path):
    """يرجّع dict: id -> dict حقول."""
    out = {}
    if not os.path.isdir(path):
        return out
    for fn in sorted(os.listdir(path)):
        p = os.path.join(path, fn)
        try:
            if fn.endswith('.gz'):
                txt = gzip.open(p, 'rt', encoding='utf-8').read()
            else:
                txt = open(p, encoding='utf-8').read()
        except Exception as e:
            print('skip %s: %s' % (fn, e), file=sys.stderr)
            continue
        txt = txt.strip()
        if not txt:
            continue
        if txt[0] == '{':
            try:
                d = json.loads(txt)
            except Exception:
                d = None
            if isinstance(d, dict):
                if 'id' in d and len(d) > 1 and not isinstance(d.get('id'), str) is False:
                    # سجل واحد {"id": ..., ...}
                    if isinstance(d.get('id'), str):
                        i = d['id']
                        out[i] = {k: v for k, v in d.items() if k != 'id'}
                        continue
                for k, v in d.items():
                    if isinstance(v, dict):
                        out[k] = v
                    elif isinstance(v, str):
                        out[k] = {'abstract': v}
                continue
        # JSONL
        for line in txt.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                r = json.loads(line)
            except Exception:
                continue
            if isinstance(r, dict) and isinstance(r.get('id'), str):
                out[r['id']] = {k: v for k, v in r.items() if k != 'id'}
    return out


def merge_books(authors):
    if not authors:
        return {'records': 0, 'filled': 0, 'conflicts': 0, 'missing': 0}
    rows = {}
    with gzip.open(BOOKS, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line:
                r = json.loads(line)
                rows[r[0]] = r
    filled = conflicts = missing = 0
    def find(i):
        r = rows.get(i)
        if r is not None:
            return r
        for pre in ('waqfeya-', 'auc-', 'toubkal-', 'tlemcen-', 'vatican-'):
            r = rows.get(pre + i)
            if r is not None:
                return r
        return None

    for i, fields in authors.items():
        r = find(i)
        if r is None:
            missing += 1
            continue
        new = (fields.get('author') or fields.get('name') or '').strip()
        if new:
            cur = (r[BOOK_AUTHOR] or '').strip()
            # القيم المكانية مش مؤلف حقيقي — بتتحسب فراغ
            if cur in PLACEHOLDER:
                cur = ''
            if not cur:
                r[BOOK_AUTHOR] = new
                filled += 1
            elif cur != new:
                conflicts += 1
        subj = (fields.get('subject') or '').strip()
        if subj:
            cur = (r[BOOK_SUBJECT] or '').strip()
            if not cur:
                r[BOOK_SUBJECT] = subj
                filled += 1
            elif cur != subj:
                conflicts += 1
    tmp = BOOKS + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        for i in sorted(rows):
            f.write(json.dumps(rows[i], ensure_ascii=False, separators=(',', ':')) + '\n')
    os.replace(tmp, BOOKS)
    return {'records': len(rows), 'filled': filled, 'conflicts': conflicts, 'missing': missing}


def merge_theses(classified):
    if not classified:
        return {'records': 0, 'filled': 0, 'conflicts': 0, 'missing': 0}
    with gzip.open(THESES, 'rt', encoding='utf-8') as f:
        doc = json.loads(f.read())
    recs = doc['records']
    by_id = {r['id']: r for r in recs}
    filled = conflicts = missing = 0
    for i, fields in classified.items():
        r = by_id.get(i)
        if r is None:
            missing += 1
            continue
        for k in THESIS_FIELDS:
            v = fields.get(k)
            if v in (None, '', [], {}):
                continue
            cur = r.get(k)
            if cur in (None, '', [], {}):
                r[k] = v
                filled += 1
            elif str(cur).strip() != str(v).strip():
                conflicts += 1
    doc['meta']['count'] = len(recs)
    tmp = THESES + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8') as f:
        f.write(json.dumps(doc, ensure_ascii=False, separators=(',', ':')))
    os.replace(tmp, THESES)
    return {'records': len(recs), 'filled': filled, 'conflicts': conflicts, 'missing': missing}


def main():
    book_fields = read_dir(AUTHORS)
    subj = read_dir(SUBJECTS)
    for k, v in subj.items():
        book_fields.setdefault(k, {}).update(v)
    # تصنيف الرسائل بيتعمل في build/merge-classify.mjs (Node)
    res = {'books': merge_books(book_fields)}
    try:
        lp = os.path.join(ROOT, 'data', 'agent-conflicts.json')
        log = json.load(open(lp, encoding='utf-8')) if os.path.exists(lp) else {}
        log['books'] = res['books']
        json.dump(log, open(lp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception:
        pass
    print('agents-merge: ' + json.dumps(res, ensure_ascii=False))


if __name__ == '__main__':
    main()
