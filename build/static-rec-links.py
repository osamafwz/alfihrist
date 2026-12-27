#!/usr/bin/env python3
# روابط rec/ داخل HTML المنشور (مش جافاسكريبت): صفحات isced + صفحات الأقسام + صفحة السجل التفاعلية.
import json, os, re, sys, gzip, html

ROOT = '/downloads/alfihrist2'
MARK = '<!-- rec-static-links -->'
END = '<!-- /rec-static-links -->'

def read_json(p):
    try:
        raw = open(p, 'rb').read()
        if raw[:2] == b'\x1f\x8b':
            raw = gzip.decompress(raw)
        return json.loads(raw.decode('utf-8'))
    except Exception:
        return None

rec = read_json(os.path.join(ROOT, 'data/rec-static.json')) or {}
FILES = rec.get('files') or {}
NPAGES = int(rec.get('count') or len(FILES))
HUBS = max(1, (NPAGES + 999) // 1000)
FAM = read_json(os.path.join(ROOT, 'data/rec-static-fam.json')) or {}
TITLES = read_json(os.path.join(ROOT, 'data/rec-static-titles.json')) or {}
print('static pages: %d · families: %d' % (len(FILES), len(FAM)))

def esc(s):
    return html.escape(str(s or ''), quote=True)

def trim(s, n=110):
    s = re.sub(r'\s+', ' ', str(s or '')).strip()
    return s if len(s) <= n else s[:n].rstrip(' ،,.:;') + '…'

def inject(path, block, anchor='</main>'):
    s = open(path, encoding='utf-8').read()
    s = re.sub(re.escape(MARK) + r'.*?' + re.escape(END), '', s, flags=re.S)
    if not block:
        open(path, 'w', encoding='utf-8').write(s)
        return 0
    i = s.rfind(anchor)
    if i < 0:
        return -1
    s = s[:i] + block + '\n' + s[i:]
    open(path, 'w', encoding='utf-8').write(s)
    return 1

def list_block(title, items, more=''):
    lis = ''.join('<li><a href="%s">%s</a></li>' % (h, t) for h, t in items)
    return '%s\n<section class="rec-static-list"><h2>%s</h2><ul>%s</ul>%s</section>\n%s' % (MARK, esc(title), lis, more, END)

# ── 1) صفحات isced ────────────────────────────────────────────────
isced_dir = os.path.join(ROOT, 'isced')
tot_links = 0
pages_hit = 0
for f in sorted(os.listdir(isced_dir)):
    if not f.endswith('.html'):
        continue
    code = f[:-5]
    data = read_json(os.path.join(ROOT, 'data/isced', code + '.json'))
    rows = (data or {}).get('rows') or []
    items = []
    for r in rows:
        if not isinstance(r, list) or len(r) < 3:
            continue
        rid = str(r[1])
        fname = FILES.get(rid)
        if not fname:
            continue
        items.append(('../rec/' + fname, trim(r[2])))
        if len(items) >= 80:
            break
    hidx = (sum(ord(c) for c in code) % HUBS)
    hub = '../rec/index.html' if hidx == 0 else '../rec/index-%d.html' % (hidx + 1)
    more = '<p><a href="%s">فهرس كل السجلات ذات النسخة الثابتة (%s)</a></p>' % (hub, format(NPAGES, ',d'))
    title = 'سجلات هذا المجال ولها نسخة ثابتة' if items else 'سجلات لها نسخة ثابتة'
    blk = list_block(title, items, more)
    r = inject(os.path.join(isced_dir, f), blk)
    if r > 0:
        pages_hit += 1
        tot_links += len(items)
print('isced: %d صفحة فيها روابط · %d رابط' % (pages_hit, tot_links))

# ── 2) صفحات الأقسام ─────────────────────────────────────────────
def best_hub(f):
    ids_all = rec.get('ids') or []
    best, bestn = 0, -1
    for h in range(0, max(1, (len(ids_all) + 999) // 1000)):
        chunk = ids_all[h * 1000:(h + 1) * 1000]
        n = sum(1 for i in chunk if FAM.get(i) == f)
        if n > bestn:
            best, bestn = h, n
    return 'index.html' if best == 0 else 'index-%d.html' % (best + 1)

SEC = [('books.html', 'books', 'الكتب'), ('theses.html', 'theses', 'الرسائل العلمية'),
       ('articles.html', 'articles', 'المقالات'), ('patents.html', 'patents', 'البراءات')]
by_fam = {}
for rid, fam in FAM.items():
    by_fam.setdefault(fam, []).append(rid)
for page, fam, label in SEC:
    ids = by_fam.get(fam, [])
    # سطر واحد صغير بس: ممنوع أي قائمة خام تزحم الصفحة — وبيوّدي لفهرس العائلة الأنسب
    hub = best_hub(fam)
    blk = '%s\n<p class="rec-static-more"><a href="rec/%s">فهرس صفحات السجلات</a></p>\n%s' % (MARK, hub, END) if ids else ''
    r = inject(os.path.join(ROOT, page), blk)
    print('%s: %s (%d رابط)' % (page, r, len(items)))

print('done')
