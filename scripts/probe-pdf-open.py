#!/usr/bin/env python3
"""Range-probe PDF links and record, per record, whether the file opens as PDF.

A 200/206 response whose first bytes are %PDF proves the file opens as PDF. It does
not prove the text is complete, so callers must not treat it as 'full'.
"""
import argparse, json, os, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = 'Mozilla/5.0 (compatible; Alfihrist link audit)'
STATE = 'data/pdf-open-checks.json'


def probe(url, referer=''):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Range': 'bytes=0-1023',
                                               'Accept': 'application/pdf,*/*', 'Referer': referer})
    try:
        with urllib.request.urlopen(req, timeout=8) as f:
            return {'state': 'opens' if f.read(4) == b'%PDF' else 'not_pdf', 'http': f.status}
    except urllib.error.HTTPError as e:
        return {'state': 'blocked' if e.code in (401, 403, 429) else 'error', 'http': e.code}
    except OSError:
        return {'state': 'network', 'http': 0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--source', required=True)
    ap.add_argument('--file-type', default='unverified')
    ap.add_argument('--workers', type=int, default=20)
    ap.add_argument('--seconds', type=int, default=90)
    a = ap.parse_args()
    import importlib.util
    spec = importlib.util.spec_from_file_location('m', 'scripts/merge-ummto-final.py')
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    it = m.records('data/master/theses.json.gz'); next(it)
    rows = [{'id': r['id'], 'download': r.get('download') or '', 'url': r.get('url') or ''}
            for r in it if r.get('source') == a.source and r.get('file_type') == a.file_type]
    known = json.load(open(STATE)) if os.path.isfile(STATE) else {}
    todo = [r for r in rows if r['id'] not in known]
    deadline = time.monotonic() + a.seconds
    def run(r):
        if time.monotonic() > deadline:
            return r['id'], None
        time.sleep(0.25)
        return r['id'], probe(r['download'], r.get('url') or '')
    def save():
        tmp = STATE + '.stage'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(known, f, ensure_ascii=False, separators=(',', ':'))
        os.replace(tmp, STATE)
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        for n, (rid, res) in enumerate(pool.map(run, todo), 1):
            if res:
                known[rid] = res
            if n % 100 == 0:
                save()
    tmp = STATE + '.stage'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(known, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, STATE)
    from collections import Counter
    mine = [known[r['id']] for r in rows if r['id'] in known]
    print(json.dumps({'todo_before': len(todo), 'checked_total': len(mine),
                      'remaining': sum(1 for r in rows if r['id'] not in known),
                      'states': dict(Counter(x['state'] for x in mine))}))


if __name__ == '__main__':
    main()
