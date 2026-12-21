import io, json, re, html

ROOT = '/downloads/alfihrist/'
J = json.load(open(ROOT + 'data/art/journals.json'))
counts = {n: c for n, c in J}

p = ROOT + 'magazines.html'
s = io.open(p, encoding='utf-8').read()

ROW = re.compile(r'<a class="mag-row" href="articles\.html\?journal=([^"]*)">\s*<span class="mag-name">(.*?)</span>\s*<span class="mag-count">([\d,]+) مقالة</span>\s*</a>', re.S)
rows = ROW.findall(s)
print('rows found', len(rows))
if not rows:
    raise SystemExit('no rows matched')

def num(n):
    return format(n, ',d')

changed = 0
rebuilt = []
for q, name_html, old in rows:
    name = html.unescape(re.sub(r'<[^>]+>', '', name_html)).strip()
    c = counts.get(name)
    if c is None:
        c = int(old.replace(',', ''))
    else:
        if c != int(old.replace(',', '')):
            changed += 1
    rebuilt.append((c, '<a class="mag-row" href="articles.html?journal=%s"><span class="mag-name">%s</span><span class="mag-count">%s مقالة</span></a>' % (q, name_html, num(c))))

rebuilt.sort(key=lambda x: -x[0])
block = '\n'.join(r[1] for r in rebuilt)

first = s.find('<a class="mag-row"')
last = s.rfind('</a>', 0, s.find('</main>') if '</main>' in s else len(s))
# replace the contiguous run of rows
start = first
end = s.find('</main>', first)
seg = s[start:end]
# keep everything after the last row inside the segment
tail_idx = seg.rfind('</a>') + len('</a>')
tail = seg[tail_idx:]
s2 = s[:start] + block + tail + s[end:]
io.open(p, 'w', encoding='utf-8').write(s2)
print('counts updated', changed, '| rows written', len(rebuilt))
