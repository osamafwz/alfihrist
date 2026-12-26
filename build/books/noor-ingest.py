#!/usr/bin/env python3
"""استقبال صفوف نور المطابقة من مصادر تانية (JSONL) وتحويلها لدفعة ingest الكتب.

صيغة الصف المتوقعة:
  {"noor_id","title","author","source","pdf","verified":true,"pages","partial_risk"?}

البوابات:
  - partial_risk بأي قيمة truthy → مرفوض (مجلدات مش كتب كاملة).
  - verified مش true → مرفوض.
  - من غير pdf أو عنوان → مرفوض.
  - منع التكرار بمفتاحين: (١) رابط/أيتم الـPDF، (٢) عنوان+مؤلف مطبَّع.
    المفتاح (١) بيتحوّل لمعرّف `noor-<md5>` فـ ingest بيمنع تكراره تلقائيًا بين الجولات.

الاستخدام:
  python3 build/books/noor-ingest.py --file /downloads/x.jsonl [--dry-run]
  # ثم بيكتب /tmp/noor_batch.json وينادي build/books/ingest.py --batch عليه
"""
import argparse, gzip, hashlib, json, os, re, subprocess, sys, unicodedata
from collections import Counter, defaultdict
from urllib.parse import urlsplit, unquote

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
INGEST = os.path.join(ROOT, 'build', 'books', 'ingest.py')


def norm(s):
    s = unicodedata.normalize('NFKC', s or '')
    s = re.sub(r'[\u064B-\u0652\u0640]', '', s)
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'\s+', ' ', s).strip().lower()


def pdfkey(u):
    """مفتاح الملف: أيتم archive.org لو موجود، وإلا الرابط من غير كويري/فراجمنت."""
    u = (u or '').strip()
    if not u:
        return ''
    p = urlsplit(u)
    host = (p.netloc or '').lower()
    path = unquote(p.path or '')
    m = re.search(r'/(?:download|details|stream)/([^/]+)', path)
    if m and ('archive.org' in host):
        return 'ia:' + m.group(1).lower()
    return (host + path).rstrip('/').lower()


def truthy(v):
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in ('1', 'true', 'yes', 'y', 'نعم')


def load_rows(path):
    raw = open(path, encoding='utf-8').read().lstrip('\ufeff')
    if raw.lstrip().startswith('['):
        return json.loads(raw)
    out = []
    for line in raw.splitlines():
        line = line.strip()
        if line:
            out.append(json.loads(line))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--emit', default='/tmp/noor_batch.json')
    ap.add_argument('--verify', action='store_true', help='يتأكد إن رابط كل صف مقبول بيرجّع PDF فعلاً قبل الكتابة')
    ap.add_argument('--emit-only', action='store_true', help='يكتب الدفعة بس وميشغّلش ingest')
    a = ap.parse_args()

    rows = load_rows(a.file)
    # مفاتيح الماستر
    pdfkeys, titlekeys, ids = set(), set(), set()
    for line in gzip.open(MASTER, 'rt', encoding='utf-8'):
        line = line.strip()
        if not line:
            continue
        r = json.loads(line)
        ids.add(r[0])
        titlekeys.add((norm(r[1]), norm(r[2])))
        for i in (10, 11):
            if len(r) > i and r[i]:
                pdfkeys.add(pdfkey(r[i]))

    rej = Counter()
    sample = defaultdict(list)
    seen_pdf, seen_title = set(), set()
    accepted = []
    for x in rows:
        title = (x.get('title') or '').strip()
        author = (x.get('author') or '').strip()
        pdf = (x.get('pdf') or '').strip()
        if x.get('partial_risk'):
            rej['partial_risk'] += 1
            if len(sample['partial_risk']) < 5:
                sample['partial_risk'].append(title[:60])
            continue
        if not truthy(x.get('verified')):
            rej['unverified'] += 1
            if len(sample['unverified']) < 5:
                sample['unverified'].append(title[:60])
            continue
        if not pdf or not pdf.lower().startswith('http'):
            rej['no_pdf'] += 1
            if len(sample['no_pdf']) < 5:
                sample['no_pdf'].append(title[:60])
            continue
        if not title:
            rej['no_title'] += 1
            continue
        k_pdf = pdfkey(pdf)
        k_title = (norm(title), norm(author))
        if k_pdf in pdfkeys or k_pdf in seen_pdf:
            rej['dup_pdf'] += 1
            if len(sample['dup_pdf']) < 5:
                sample['dup_pdf'].append(title[:60])
            continue
        if k_title in titlekeys or k_title in seen_title:
            rej['dup_title'] += 1
            if len(sample['dup_title']) < 5:
                sample['dup_title'].append(title[:60])
            continue
        seen_pdf.add(k_pdf)
        seen_title.add(k_title)
        rid = 'noor-' + hashlib.md5(k_pdf.encode('utf-8')).hexdigest()[:16]
        if rid in ids:
            rid = rid + '-' + hashlib.md5((k_pdf + title).encode('utf-8')).hexdigest()[:4]
        ids.add(rid)
        pg = str(x.get('pages') or '').strip()
        accepted.append({
            'id': rid,
            'title': title,
            'author': author,
            'publisher': '',
            'place': '',
            'date': '',
            'language': '',
            'pages': pg if pg.isdigit() and int(pg) > 0 else '',
            'subject': '',
            'handle': '',
            'pdf_lo': pdf,
            'pdf_hi': '',
            'provider': (x.get('source') or '').strip()[:200],
            'file_kind': '',
        })

    if a.verify and accepted:
        import subprocess as _sp
        bad = []
        for r in accepted:
            u = r['pdf_lo']
            ok = False
            for args in (['-sS', '-L', '--max-time', '40', '-r', '0-4', u], ['-sS', '-L', '-I', '--max-time', '40', u]):
                try:
                    out = _sp.run(['curl'] + args, capture_output=True, timeout=60).stdout[:2048]
                except Exception:
                    out = b''
                if b'%PDF' in out:
                    ok = True
                    break
            if not ok:
                bad.append([r['id'], r['title'][:50], u[:90]])
        print(json.dumps({'verify_bad': len(bad), 'verify_sample': bad[:10]}, ensure_ascii=False))
        if bad:
            drop = {b[0] for b in bad}
            accepted = [r for r in accepted if r['id'] not in drop]
            print('اتشال %d صف رابطهم مش PDF' % len(drop))

    print(json.dumps({'rows': len(rows), 'accepted': len(accepted),
                      'rejected': dict(rej), 'rejected_total': sum(rej.values()),
                      'samples': dict(sample)}, ensure_ascii=False))
    if a.dry_run:
        print('dry-run: مفيش كتابة')
        return 0
    if not accepted:
        print('مفيش صف مقبول — مفيش كتابة')
        return 0
    json.dump(accepted, open(a.emit, 'w', encoding='utf-8'), ensure_ascii=False)
    print('batch →', a.emit)
    if a.emit_only:
        return 0
    rc = subprocess.call([sys.executable, INGEST, '--batch', a.emit])
    return rc


if __name__ == '__main__':
    raise SystemExit(main())
