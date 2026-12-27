#!/usr/bin/env python3
# أرقام الجامعات في universities.html (ووسومها) تتولد من stats.json + data/uni/index.json
# بدل ما تكون مكتوبة بالإيد وقيمها قديمة (كانت 2,282 جامعة / 430,228 سجل).
import json, os, re, sys

ROOT = '/downloads/alfihrist2'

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

UF = format(U, ',d')
LF = format(L, ',d')

RF = format(int(stats.get('repositories') or 0), ',d')
FF = str(int(stats.get('fields') or 0))
TH = format(int(stats.get('theses') or 0), ',d')

def fix_file(p):
    s = open(p, encoding='utf-8').read()
    o = s
    s = re.sub(r'([0-9][0-9,]*)\s*جامعة(?!\s*ومصدر)', UF + ' جامعة', s)
    s = re.sub(r'([0-9][0-9,]*)\s*جامعات', UF + ' جامعات', s)
    s = re.sub(r'([0-9][0-9,]*)\s*سجل مرتبط', LF + ' سجل مرتبط', s)
    s = re.sub(r'([0-9][0-9,]*)\s*رسالة جامعية', TH + ' رسالة جامعية', s)
    s = re.sub(r'([0-9][0-9,]*)\s*مستودعًا', RF + ' مستودعًا', s)
    s = re.sub(r'([0-9][0-9,]*)\s*مجالًا', FF + ' مجالًا', s)
    if s != o:
        open(p, 'w', encoding='utf-8').write(s)
        return True
    return False

changed = []
for name in sorted(os.listdir(ROOT)):
    if name.endswith('.html') and not name.startswith('preview-'):
        if fix_file(os.path.join(ROOT, name)):
            changed.append(name)

print('أرقام: %s جامعة · %s سجل مرتبط · %s مستودعًا · %s مجالًا' % (UF, LF, RF, FF))
print('صفحات اتحدثت (%d): %s' % (len(changed), ', '.join(changed) if changed else 'مفيش — كله مطابق'))
