#!/usr/bin/env python3
"""فحص روابط PDF لدفعات الوقفية على دفعات مع استكمال.

يقرا ملفات CSV في /downloads/waqfeya_0*.csv، وبيفحص كل pdf_url بطلب صغير (Range 0-2047)
بترويسة متصفح. النتيجة بتتكتب سطر لكل سجل في data/waqfeya_links.jsonl (id, url, ok, code)
وبيتخطى اللي اتفحص قبل كده عند إعادة التشغيل.

Usage:
  python3 scripts/verify-pdf-links.py [--limit N] [--delay 0.4] [--timeout 20] [--retry-delay 3]
"""
import argparse, csv, glob, json, os, time, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'waqfeya_links.jsonl')
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36')


def check(url, timeout):
    req = urllib.request.Request(url, method='GET')
    req.add_header('User-Agent', UA)
    req.add_header('Range', 'bytes=0-2047')
    req.add_header('Referer', 'https://waqfeya.net/')
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read(16)
    except urllib.error.HTTPError as e:
        return e.code, b''
    except Exception:
        return 0, b''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--delay', type=float, default=0.4)
    ap.add_argument('--timeout', type=int, default=20)
    ap.add_argument('--retry-delay', type=float, default=3.0)
    a = ap.parse_args()

    done = {}
    if os.path.exists(OUT):
        for line in open(OUT, encoding='utf-8'):
            line = line.strip()
            if line:
                r = json.loads(line)
                done[r['id']] = r

    rows = []
    seen = set()
    for f in sorted(glob.glob('/downloads/waqfeya_0*.csv')):
        for r in csv.DictReader(open(f, encoding='utf-8')):
            i = (r.get('id') or '').strip()
            if not i or i in seen:
                continue
            seen.add(i)
            rows.append(r)

    todo = [r for r in rows if (r.get('pdf_url') or '').strip() and r['id'] not in done]
    if a.limit:
        todo = todo[:a.limit]
    print('total=%d already=%d todo=%d' % (len(rows), len(done), len(todo)), flush=True)

    ok = dead = 0
    with open(OUT, 'a', encoding='utf-8') as out:
        for n, r in enumerate(todo, 1):
            url = r['pdf_url'].strip()
            code, head = check(url, a.timeout)
            good = code in (200, 206) and head[:4] == b'%PDF'
            if not good and code in (0, 403, 429):
                time.sleep(a.retry_delay)
                code2, head2 = check(url, a.timeout)
                if code2 in (200, 206) and head2[:4] == b'%PDF':
                    code, good = code2, True
            out.write(json.dumps({'id': r['id'], 'url': url, 'ok': good, 'code': code}, ensure_ascii=False) + '\n')
            out.flush()
            ok += good
            dead += not good
            if n % 25 == 0:
                print('  %d/%d ok=%d dead=%d' % (n, len(todo), ok, dead), flush=True)
            time.sleep(a.delay)
    print('done ok=%d dead=%d total_checked=%d' % (ok, dead, len(done) + len(todo)), flush=True)


if __name__ == '__main__':
    main()
