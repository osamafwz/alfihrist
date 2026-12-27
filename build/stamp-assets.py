"""وحّد ?v= لكل ملفات CSS/JS على كل صفحات HTML وجوّه الـimports نفسها
بنفس هاش ASSET_V اللي build.mjs بيحسبه — عشان مفيش صفحة ولا ملف JS يفضل على نسخة قديمة في الكاش.
الهاش بيتحسب على المحتوى بعد شيل أي ?v= قديم، فالقيمة ثابتة مهما شغّلنا السكربت."""
import hashlib, glob, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSS = sorted(glob.glob(os.path.join(ROOT, 'assets', 'css', '*.css')))
JS = sorted(glob.glob(os.path.join(ROOT, 'assets', 'js', '*.js')))
ALL = CSS + JS
VER_RE = re.compile(rb'\?v=[0-9a-z]+')

h = hashlib.sha1()
for p in ALL:
    with open(p, 'rb') as fh:
        h.update(VER_RE.sub(b'', fh.read()))
V = h.hexdigest()[:10]

NAMES = sorted({os.path.basename(p) for p in ALL}, key=len, reverse=True)
pat = re.compile('(' + '|'.join(re.escape(n) for n in NAMES) + r')\?v=[0-9a-z]+')
repl = lambda m: m.group(1) + '?v=' + V

changed = 0
html = (sorted(glob.glob(os.path.join(ROOT, '*.html'))) +
        sorted(glob.glob(os.path.join(ROOT, 'topic', '*.html'))) +
        sorted(glob.glob(os.path.join(ROOT, 'uni', '*.html'))) +
        sorted(glob.glob(os.path.join(ROOT, 'isced', '*.html'))))
for p in html:
    s = open(p, encoding='utf-8').read()
    new, n = pat.subn(repl, s)
    if n and new != s:
        open(p, 'w', encoding='utf-8').write(new)
        changed += 1

js_changed = 0
for p in JS:
    s = open(p, encoding='utf-8').read()
    new, n = pat.subn(repl, s)
    if n and new != s:
        open(p, 'w', encoding='utf-8').write(new)
        js_changed += 1

print('stamp-assets: v=' + V + ' on ' + str(changed) + ' pages, ' + str(js_changed) + ' js files')
