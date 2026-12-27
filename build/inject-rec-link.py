#!/usr/bin/env python3
# يحقن سكربت روابط «النسخة الثابتة» في صفحات الموقع (بدون تكرار).
import os, sys

ROOT = '/downloads/alfihrist2'
TAG = '<script src="assets/js/rec-static-link.js" defer></script>\n'
SKIP_DIRS = {'rec', 'node_modules', '.git', 'build', 'assets', 'data', 'search'}
EXTRA = ['uni/index.html'] + ['isced/' + f for f in sorted(os.listdir(os.path.join(ROOT, 'isced')))] if os.path.isdir(os.path.join(ROOT, 'isced')) else ['uni/index.html']

def patch(path):
    try:
        s = open(path, encoding='utf-8').read()
    except Exception:
        return False
    if 'rec-static-link.js' in s:
        return False
    i = s.rfind('</body>')
    if i < 0:
        return False
    open(path, 'w', encoding='utf-8').write(s[:i] + TAG + s[i:])
    return True

n = 0
for name in sorted(os.listdir(ROOT)):
    if name.endswith('.html') and not name.startswith('preview-'):
        n += patch(os.path.join(ROOT, name))
for rel in EXTRA:
    p = os.path.join(ROOT, rel)
    if os.path.exists(p):
        n += patch(p)
print('inject-rec-link: %d صفحة' % n)
