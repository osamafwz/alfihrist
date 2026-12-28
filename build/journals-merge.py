#!/usr/bin/env python3
"""Add ASJP journals (and any later ASJP batches' journals) to journals.json + magazines.html.

A journal qualifies when at least one article in the index carries it and its
article ids come from ASJP (`asjp-<id>`).  Idempotent: existing names are left alone,
only missing ones are appended.  Rows are appended to the end of the magazine run in
magazines.html; build/mag-counts.py then re-sorts the whole run by article count.
"""
import glob, gzip, json, re, html, urllib.parse, os

ROOT = '/downloads/alfihrist'
MAG = os.path.join(ROOT, 'magazines.html')
J_PATH = os.path.join(ROOT, 'data', 'art', 'journals.json')


def counts():
    tot, asjp = {}, {}
    # FIX (Bundle 3): '*.json' ONLY. Globbing '*.json*' read every shard twice
    # (.json + .json.gz) and doubled journal counts in magazines.html/mags-all
    # (5,048 journals exactly x2, sum 911,685 > 697,132 articles).
    for f in glob.glob(os.path.join(ROOT, 'data', 'art', 'meta', '*.json')):
        raw = open(f, 'rb').read()
        if raw[:2] == b'\x1f\x8b':
            raw = gzip.decompress(raw)
        for r in json.loads(raw):
            if not r or len(r) < 4 or not r[3]:
                continue
            n = re.sub(r'\s+', ' ', str(r[3])).strip()
            tot[n] = tot.get(n, 0) + 1
            if str(r[0]).startswith('asjp-'):
                asjp[n] = asjp.get(n, 0) + 1
    return tot, asjp


def main():
    tot, asjp = counts()
    # Guard: counted articles can never exceed the article total.
    _mf = os.path.join(ROOT, 'data', 'art', 'manifest.json')
    if os.path.exists(_mf):
        _total = json.load(open(_mf, encoding='utf-8')).get('count', 0)
        assert sum(tot.values()) <= _total, \
            'journal counts %d exceed articles %d (double-count?)' % (sum(tot.values()), _total)
    J = json.load(open(J_PATH, encoding='utf-8'))
    have = [(it[0] if isinstance(it, list) else it.get('name')) for it in J]
    have_set = {n for n in have if n}
    new = sorted(((n, tot[n]) for n in asjp if n not in have_set), key=lambda x: -x[1])
    if not new:
        print('journals-merge: nothing new')
        return

    J = J + [[n, c] for n, c in new]
    J.sort(key=lambda it: -(it[1] if isinstance(it, list) else it.get('count') or 0))
    json.dump(J, open(J_PATH, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('journals-merge: journals.json %d -> %d (+%d)' % (len(have), len(J), len(new)))

    s = open(MAG, encoding='utf-8').read()
    rows = []
    for n, c in new:
        q = urllib.parse.quote(n, safe='')
        rows.append('<a class="mag-row" href="articles.html?journal=%s"><span class="mag-name">%s</span><span class="mag-count">%s مقالة</span></a>'
                    % (q, html.escape(n, quote=False), format(c, ',d')))
    anchor = s.rfind('</a>', 0, s.find('</main>'))
    s = s[:anchor + 4] + ''.join(rows) + s[anchor + 4:]
    open(MAG, 'w', encoding='utf-8').write(s)
    print('journals-merge: magazines.html rows +%d' % len(rows))


if __name__ == '__main__':
    main()
