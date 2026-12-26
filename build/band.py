#!/usr/bin/env python3
"""Wrap each page's title block in a navy `.band` so inner pages match the homepage.

Idempotent: a block already inside `<div class="band">` is left alone.
"""
import glob, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

TITLE_RE = re.compile(
    r'(<main[^>]*>\s*)(<nav class="crumbs">.*?</nav>\s*)?(<h1 class="page-title">.*?</h1>\s*)(<p class="page-sub">.*?</p>)',
    re.S)


def wrap_titles(html):
    if '<div class="band">' in html:
        return html, 0
    def repl(m):
        head, crumbs, h1, sub = m.group(1), m.group(2) or '', m.group(3), m.group(4)
        return head + '<div class="band">' + crumbs + h1 + sub + '</div>'
    new, n = TITLE_RE.subn(repl, html, count=1)
    return new, n


def add_band_class(html, cls):
    # <section class="page-head"> / <section class="ph"> -> add band
    pat = re.compile(r'<section class="(' + cls + r')"')
    if pat.search(html):
        html = pat.sub(lambda m: '<section class="' + m.group(1) + ' band"', html, count=1)
        return html, 1
    return html, 0


def main():
    targets = ['about.html', 'contact.html', '404.html', 'universities.html', 'topics.html',
               'topics-articles.html', 'articles.html', 'books.html', 'magazines.html', 'article.html']
    targets += [os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, 'topic', '*.html'))]
    targets += [os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, 'uni', '*.html'))]
    changed = 0
    for rel in targets:
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            continue
        s = open(p, encoding='utf-8').read()
        orig = s
        s, n1 = wrap_titles(s)
        s, n2 = add_band_class(s, 'page-head|ph|art-head')
        if s != orig:
            open(p, 'w', encoding='utf-8').write(s)
            changed += 1
    print('pages changed:', changed, 'of', len(targets))


if __name__ == '__main__':
    main()
