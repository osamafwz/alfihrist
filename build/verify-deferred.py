#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""التحقق الآمن من الروابط المؤجلة (خاصة archive.org).

قاعدة المولى: مفيش سجل بلا PDF متحقق. و000 (مهلة) مش 404 — الرابط يفضل «مؤجل»
ويتعاد عليه بهدوء، مش يتحسب ميت.

الاستخدام:
  python3 build/verify-deferred.py --limit 200 [--host archive.org] [--concurrency 2]
                                   [--delay 6] [--timeout 60]

الطابور: data/deferred-queue.json
  {"items": {"<url>": {"attempts": 0, "last": null, "status": "deferred", "host": "...", "src": "..."}}}
الحالات: deferred · ok · dead (404/410 أو 200 مش PDF) · deferred3 (فشل ٣ محاولات — يفضل مؤجل)
"""
import argparse, json, os, sys, time, threading, queue, urllib.request, urllib.error
from datetime import datetime, timezone
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QP = os.path.join(ROOT, 'data', 'deferred-queue.json')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'

def load():
    try:
        return json.load(open(QP, encoding='utf-8'))
    except Exception:
        return {'items': {}}

def save(q):
    tmp = QP + '.tmp'
    json.dump(q, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    os.replace(tmp, QP)

def probe(url, timeout):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Range': 'bytes=0-1023', 'Accept': 'application/pdf,*/*'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            ct = (r.headers.get('Content-Type') or '').lower()
            code = r.getcode()
            return ('ok' if 'application/pdf' in ct else 'dead'), code, ct
    except urllib.error.HTTPError as e:
        code = e.code
        if code in (404, 410):
            return 'dead', code, ''
        return 'deferred', code, ''
    except Exception:
        return 'deferred', 0, ''


def probe_deep(url, timeout, max_bytes=60 * 1024 * 1024):
    """فحص عميق: الهيدر لوحده مش كفاية. غير archive.org: الملف لازم يتفتح وعدد صفحاته يتقرأ."""
    st, code, ct = probe(url, timeout)
    if st != 'ok':
        return st, code, ''
    host = (urlsplit(url).netloc or '').lower()
    if 'archive.org' in host:
        return 'ok', code, 'header'
    import subprocess, tempfile
    fd, path = tempfile.mkstemp(suffix='.pdf'); os.close(fd)
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/pdf,*/*'})
        got = 0
        with urllib.request.urlopen(req, timeout=timeout) as r, open(path, 'wb') as out:
            while True:
                b = r.read(1 << 16)
                if not b: break
                got += len(b)
                if got > max_bytes: break
                out.write(b)
        if got < 1024:
            return 'dead', code, 'empty'
        pr = subprocess.run(['pdfinfo', path], capture_output=True, text=True, timeout=60)
        pages = 0
        for line in (pr.stdout or '').splitlines():
            if line.lower().startswith('pages:'):
                try: pages = int(line.split(':')[1].strip())
                except Exception: pages = 0
                break
        if pages > 0:
            return 'ok', code, 'pages=%d' % pages
        if pr.returncode != 0 or 'corrupt' in ((pr.stderr or '') + (pr.stdout or '')).lower():
            return 'dead', code, 'corrupt'
        return 'dead', code, 'pages=0'
    except subprocess.TimeoutExpired:
        return 'deferred', code, 'pdfinfo-timeout'
    except Exception as e:
        return 'deferred', code, 'dl:' + type(e).__name__
    finally:
        try: os.unlink(path)
        except Exception: pass

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=200)
    ap.add_argument('--host', default='')
    ap.add_argument('--concurrency', type=int, default=2)
    ap.add_argument('--delay', type=float, default=6.0)
    ap.add_argument('--timeout', type=float, default=60.0)
    ap.add_argument('--max-attempts', type=int, default=3)
    ap.add_argument('--deep', action='store_true')
    a = ap.parse_args()

    q = load(); items = q['items']
    todo = [u for u, v in items.items()
            if v.get('status') in ('deferred', 'deferred3')
            and (not a.host or a.host in (urlsplit(u).netloc or ''))]
    todo = todo[:a.limit]
    if not todo:
        print(json.dumps({'checked': 0, 'note': 'queue empty'})); return

    out = queue.Queue()
    for u in todo: out.put(u)
    lock = threading.Lock()
    stats = {'ok': 0, 'dead': 0, 'deferred': 0, 'deferred3': 0}

    def worker():
        while True:
            try: u = out.get_nowait()
            except queue.Empty: return
            if a.deep:
                st, code, note = probe_deep(u, a.timeout)
            else:
                st, code, ct = probe(u, a.timeout); note = ''
            with lock:
                it = items[u]
                it['attempts'] = int(it.get('attempts') or 0) + 1
                it['last'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
                it['code'] = code
                if note: it['note'] = note
                if st == 'ok':
                    it['status'] = 'ok'; stats['ok'] += 1
                elif st == 'dead':
                    it['status'] = 'dead'; stats['dead'] += 1
                elif it['attempts'] >= a.max_attempts:
                    it['status'] = 'deferred3'; stats['deferred3'] += 1
                else:
                    it['status'] = 'deferred'; stats['deferred'] += 1
            out.task_done()
            time.sleep(a.delay)

    ths = [threading.Thread(target=worker, daemon=True) for _ in range(max(1, a.concurrency))]
    [t.start() for t in ths]
    [t.join() for t in ths]
    save(q)
    print(json.dumps({'checked': len(todo), **stats}))

if __name__ == '__main__':
    main()
