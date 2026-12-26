import json, re, subprocess

def load(text):
    m = re.search(r'const DATA = (\[.*?\]);\n', text, re.S)
    return {a['n']: {g for g in {w[3] for w in a['w']}} for a in json.loads(m.group(1))}

old = load(subprocess.check_output(['git', 'show', 'HEAD:adab-ar.html'], text=True))
new = load(open('adab-ar.html', encoding='utf-8').read())

gens = ['روايه', 'مسرح', 'فكر', 'شعر', 'مذكرات', 'متفرقات']
moved = []
for name in sorted(set(old) | set(new)):
    o, n = old.get(name, set()), new.get(name, set())
    if o != n:
        left = sorted(o - n)
        joined = sorted(n - o)
        if left or joined:
            moved.append((name, left, joined))
for name, left, joined in moved:
    print('%-24s شيل من: %-28s حط في: %s' % (name, ','.join(left) or '-', ','.join(joined) or '-'))
print('total changed authors:', len(moved))
