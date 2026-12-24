#!/usr/bin/env python3
"""بوابة تشغيل isced.py: يتشغّل لو عدّى 6 ساعات أو زاد 5000 سجل — غير كده يتخطى.
الحالة على الديسك في data/isced-state.json: {"ts": <epoch>, "total": <records>, "ran": <iso>}."""
import json, os, sys, time, gzip, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE = os.path.join(ROOT, 'data', 'isced-state.json')
MASTERS = [
    os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz'),
    os.path.join(ROOT, 'data', 'master', 'articles.jsonl.gz'),
    os.path.join(ROOT, 'data', 'master', 'theses.json.gz'),
]
MAX_AGE = 6 * 3600
# أمر المولى: كل ٦ ساعات أو لما يزيد ٥٠٠٠ سجل (ما يتغيّرش).
# التوليد بيتشغّل جوه البناء نفسه عن طريق البوابة دي.
MAX_DELTA = 5000


def total_records():
    # قراءة ملفات صغيرة جاهزة بدل فك ضغط الماستر (الذاكرة ضيقة والوقت محدود).
    # stats.json = الرسائل، manifest الكتب/المقالات بيتكتبوا في الإدخال.
    def j(p, *keys):
        try:
            d = json.load(open(os.path.join(ROOT, p), encoding='utf-8'))
            for k in keys:
                d = d.get(k) if isinstance(d, dict) else None
            return int(d or 0)
        except Exception:
            return 0
    return (j('data/stats.json', 'total')
            + j('data/books/manifest.json', 'count')
            + j('data/art/manifest.json', 'count'))


def main():
    force = '--force' in sys.argv
    total = total_records()
    st = {}
    if os.path.exists(STATE):
        try:
            st = json.load(open(STATE, encoding='utf-8'))
        except Exception:
            st = {}
    age = time.time() - float(st.get('ts') or 0)
    delta = total - int(st.get('total') or 0)
    failed_at = int(st.get('failed_at') or 0)
    if failed_at and time.time() - failed_at < 6 * 3600 and not force:
        print('isced: متخطّى (فشل قبل %.0f دقيقة — مش هنعيده دلوقتي)' % ((time.time() - failed_at) / 60))
        return 0
    # أمر المولى 2026-12-24: البوابة تشتغل مع أي تغيير (زيادة أو حذف) مع نفس شرط العمر،
    # عشان أرقام isced تطابق الماستر دايمًا بعد أي حذف/إضافة.
    due = (force or age >= MAX_AGE or delta != 0 or delta >= MAX_DELTA
           or not os.path.exists(os.path.join(ROOT, 'data', 'isced.json')))
    if not due:
        print('isced: متخطّى (آخر تشغيل %s · فارق %d سجل · %.1f ساعة)' % (st.get('ran', '؟'), delta, age / 3600))
        return 0
    # التصنيف مقسّم على 3 عمليات (theses/books/articles) + دمج:
    # isced.py الواحد بيموت OOM عند ~1.7GB، والتقسيم بيطلّع نفس المخرجات.
    rc = 0
    for kind in ('theses', 'books', 'articles'):
        rc = subprocess.call(['python3', os.path.join(ROOT, 'build', 'isced-kind.py'), '--kind', kind])
        if rc != 0:
            break
    if rc == 0:
        rc = subprocess.call(['python3', os.path.join(ROOT, 'build', 'isced-merge.py')])
    if rc != 0:
        # ما نوقفش البناء: التصنيف القديم بيفضل مكانه، والبناء يكمل بيه
        print('isced: فشل (rc=%d) — البناء هيكمل بالتصنيف القديم' % rc)
        try:
            st['failed_at'] = int(time.time())
            json.dump(st, open(STATE, 'w', encoding='utf-8'))
        except Exception:
            pass
        return 0
    json.dump({'ts': int(time.time()), 'total': total, 'ran': time.strftime('%Y-%m-%dT%H:%M:%S')},
              open(STATE, 'w', encoding='utf-8'))
    print('isced: اتشغّل (%d سجل)' % total)
    return 0


if __name__ == '__main__':
    sys.exit(main())
