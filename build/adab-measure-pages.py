import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

SIZES = json.load(open('data/adab/sizes.json', encoding='utf-8'))
PAGES_PATH = 'data/adab/pages.json'
pages = json.load(open(PAGES_PATH, encoding='utf-8')) if os.path.exists(PAGES_PATH) else {}

import gzip
ids = set(SIZES)
urls = {}
with gzip.open('data/master/books/books.jsonl.gz', 'rt', encoding='utf-8') as f:
    for line in f:
        try:
            r = json.loads(line)
        except Exception:
            continue
        if r[0] in ids:
            u = (r[10] or r[11] or '').strip()
            if u:
                urls[r[0]] = u

todo = [i for i in urls if i not in pages]
print('to measure:', len(todo), 'already:', len(pages))

def count_pages(rid):
    url = urls[rid]
    # جرّب ذيل الملف أولًا (أسرع بكتير)
    out = subprocess.run(['curl', '-sL', '-m', '40', '-r', '-131072', url], capture_output=True).stdout
    m = re.findall(rb'/Count\s+(\d+)', out)
    if m:
        try:
            n = max(int(x) for x in m)
            if 0 < n < 100000:
                return rid, n
        except Exception:
            pass
    # fallback: نزّل الملف كامل وقيسه
    tmp = '/tmp/p_%s.pdf' % rid.replace('/', '_')
    subprocess.run(['curl', '-sL', '-m', '180', '-o', tmp, url], capture_output=True)
    info = subprocess.run(['pdfinfo', tmp], capture_output=True, text=True).stdout
    try:
        os.remove(tmp)
    except Exception:
        pass
    for line in info.splitlines():
        if line.startswith('Pages:'):
            return rid, int(line.split(':')[1].strip())
    return rid, 0

done = 0
with ThreadPoolExecutor(max_workers=10) as ex:
    for rid, n in ex.map(count_pages, todo):
        pages[rid] = n
        done += 1
        if done % 50 == 0:
            json.dump(pages, open(PAGES_PATH + '.tmp', 'w'), ensure_ascii=False)
            os.replace(PAGES_PATH + '.tmp', PAGES_PATH)
            print('progress', done, flush=True)

json.dump(pages, open(PAGES_PATH + '.tmp', 'w'), ensure_ascii=False)
os.replace(PAGES_PATH + '.tmp', PAGES_PATH)
found = sum(1 for v in pages.values() if v)
print('measured', len(pages), 'with pages', found)
