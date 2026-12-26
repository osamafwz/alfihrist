#!/usr/bin/env python3
# يضبط JSON-LD (CollectionPage) في magazines.html على عدد المجلات الحقيقي من manifest المقالات.
# magazines.html ملف ثابت لا يُبنى من build.mjs، فالتحديث هنا بعد كل build.
import json, gzip, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MF = os.path.join(ROOT, 'data', 'art', 'manifest.json')
PAGE = os.path.join(ROOT, 'magazines.html')
BASE = 'https://osamafwz.github.io/alfihrist'


def load_manifest():
    if os.path.exists(MF + '.gz'):
        with gzip.open(MF + '.gz', 'rt', encoding='utf-8') as f:
            return json.load(f)
    if os.path.exists(MF):
        with open(MF, encoding='utf-8') as f:
            return json.load(f)
    return {}


def main():
    mf = load_manifest()
    n = mf.get('journalCount')
    if not n:
        print('mag-jsonld: مفيش journalCount في manifest', file=sys.stderr)
        return 1
    if not os.path.exists(PAGE):
        print('mag-jsonld: magazines.html مش موجود', file=sys.stderr)
        return 1
    ld = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        'name': 'المجلات العلمية والدوريات',
        'url': BASE + '/magazines.html',
        'numberOfItems': int(n),
        'inLanguage': 'ar',
        'isPartOf': {'@type': 'WebSite', 'name': 'الفهرست', 'url': BASE + '/'},
    }
    tag = '<script id="ld-json" type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(',', ':')) + '</script>'
    with open(PAGE, encoding='utf-8') as f:
        html = f.read()
    html = re.sub(r'<script id="ld-json" type="application/ld\+json">.*?</script>', '', html, flags=re.S)
    if '</head>' not in html:
        print('mag-jsonld: مفيش </head>', file=sys.stderr)
        return 1
    html = html.replace('</head>', tag + '</head>', 1)
    with open(PAGE, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'mag-jsonld: CollectionPage numberOfItems={n}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
