import gzip, json, os, shutil, time

MASTER = 'data/master/books/books.jsonl.gz'
BK = MASTER + '.bak-thatcher-' + time.strftime('%Y%m%d-%H%M%S')

# 1) تاتشر: السجل موجود لكن موضوعه «سير وزراء» — نخليه مذكرات زي أمر المولى
changed = 0
shutil.copy2(MASTER, BK)
tmp = MASTER + '.tmp'
with gzip.open(MASTER, 'rt', encoding='utf-8') as src, gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as dst:
    for line in src:
        if '"kb-20241117_20241117_0715"' in line:
            r = json.loads(line)
            if r[8] != 'مذكرات / سيرة ذاتية':
                r[8] = 'مذكرات / سيرة ذاتية'
                line = json.dumps(r, ensure_ascii=False) + '\n'
                changed += 1
        dst.write(line)
os.replace(tmp, MASTER)
print('thatcher_subject_updated', changed, 'backup', BK)

# 2) أضف الأدباء الخمسة لملف أدباء المكتبة (بدون صور — هيظهر مكان «لا صورة»)
p = 'data/adab/authors.json'
d = json.load(open(p, encoding='utf-8'))
have = {a['name'] for a in d['arabic']} | {a['name'] for a in d['world']}
add_world = ['مارجريت تاتشر', 'بريمو ليفي', 'شارلي شابلن', 'نيكيتا خروتشوف']
add_ar = ['علاء الديب']
added = []
for name in add_ar:
    if name not in have:
        d['arabic'].append({'name': name, 'section': 'arabic', 'rank': 0, 'file': '', 'bytes': 0,
                            'file_title': '', 'artist': '', 'license': '', 'commons': ''})
        added.append(name)
for name in add_world:
    if name not in have:
        d['world'].append({'name': name, 'section': 'world', 'rank': 0, 'file': '', 'bytes': 0,
                           'file_title': '', 'artist': '', 'license': '', 'commons': ''})
        added.append(name)
json.dump(d, open(p + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
os.replace(p + '.tmp', p)
print('authors_added', added, 'ar_now', len(d['arabic']), 'world_now', len(d['world']))
