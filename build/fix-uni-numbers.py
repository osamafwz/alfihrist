#!/usr/bin/env python3
# أرقام الجامعات في صفحات الجذر (ووسوم meta/og/twitter) تتولد من stats.json + data/uni/index.json
# بدل ما تكون مكتوبة بالإيد وقيمها قديمة (كانت 2,282 جامعة / 430,228 سجل).
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NUM = r'([0-9][0-9,]*)'
GAP = r'((?:\s*</?[a-zA-Z][^>]*>|\s)*)'   # وسم/مسافة بين الرقم والكلمة

def read_json(p, fb):
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return fb

stats = read_json(os.path.join(ROOT, 'data/stats.json'), {})
unis = read_json(os.path.join(ROOT, 'data/uni/index.json'), [])
U = int(stats.get('universities') or len(unis) or 0)
L = sum(int(r[1]) for r in unis if isinstance(r, list) and len(r) > 1) if isinstance(unis, list) else 0
if not U or not L:
    print('SKIP: مفيش أرقام جامعة (stats.universities=%s, linked=%s)' % (U, L))
    sys.exit(0)

F = {k: format(int(v or 0), ',d') for k, v in
     [('u', U), ('l', L), ('r', stats.get('repositories')), ('t', stats.get('theses'))]}
F['f'] = str(int(stats.get('fields') or 0))

def swap(text, word, value, guard=None):
    pat = re.compile(NUM + GAP + word + (guard or ''))
    def rep(m):
        if m.group(1) == value:
            return m.group(0)
        return value + m.group(2) + word
    return pat.sub(rep, text)

def fix_file(p):
    s = open(p, encoding='utf-8').read()
    o = s
    s = swap(s, 'جامعة', F['u'], r'(?!\s*ومصدر)')
    s = swap(s, 'جامعات', F['u'])
    s = swap(s, 'سجل مرتبط', F['l'])
    s = swap(s, 'رسالة جامعية', F['t'])
    s = swap(s, 'مستودعًا', F['r'])
    s = swap(s, 'مجالًا', F['f'])
    if s != o:
        open(p, 'w', encoding='utf-8').write(s)
        return True
    return False

changed = []
for name in sorted(os.listdir(ROOT)):
    if name.endswith('.html') and not name.startswith('preview-'):
        if fix_file(os.path.join(ROOT, name)):
            changed.append(name)

print('أرقام: %s جامعة · %s سجل مرتبط · %s مستودعًا · %s مجالًا' % (F['u'], F['l'], F['r'], F['f']))
print('صفحات اتحدثت (%d): %s' % (len(changed), ', '.join(changed) if changed else 'مفيش — كله مطابق'))
